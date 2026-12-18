/**
 * opencode-voz-pt — porte do plugin `dsh-voz-pt` (DeepSeek Harness) para
 * OpenCode V2 como tool de transcrição local em pt-BR.
 *
 * O original registra um provider `speechToText` no Cordis e injeta um botão
 * de microfone no compositor do DSH; nada disso existe no OpenCode. Este
 * porte reaproveita o engine Whisper/sherpa-onnx e o gerenciador de modelos
 * do repo e expõe uma única tool:
 *
 *   voz_pt_transcrever_audio { audioPath, model? } -> texto transcrito
 *
 * O áudio é lido de um arquivo WAV no disco (qualquer sampleRate/canais;
 * convertido para mono 16 kHz internamente). A gravação é externa — ex.:
 * `ffmpeg -f pulse -i default -ar 16000 -ac 1 voz.wav` ou um gravador do SO.
 * Nada sai da máquina: inferência e download dos modelos são locais
 * (HuggingFace, SHA-256 fixado, reaproveitando ~/.dsh/voz-pt).
 */
import { Plugin } from '@opencode/plugin'
import { randomUUID } from 'node:crypto'
import { appendFile, mkdir, readFile, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { normalizeConfig } from './lib/config.js'
import { WhisperEngine } from './lib/engine.js'
import { ModelManager } from './lib/manager.js'
import { MODEL_IDS, modelTotalBytes } from './lib/models.js'
import { StreamingEngine } from './lib/streaming-engine.js'
import { decodeWaveFlexible } from './lib/wave.js'
import { VozPt } from './rpc.js'

/** PCM16 LE mono 16 kHz (base64) -> Float32Array [-1, 1]. */
function pcm16ToFloat32(buffer) {
  const count = Math.floor(buffer.length / 2)
  const view = new DataView(buffer.buffer, buffer.byteOffset, count * 2)
  const samples = new Float32Array(count)
  for (let i = 0; i < count; i += 1) samples[i] = view.getInt16(i * 2, true) / 32768
  return samples
}

const WHISPER_MODELS = MODEL_IDS.filter((id) => id !== 'streaming-pt')

/**
 * Log de diagnóstico do ditado (somente com `options.debug === true`):
 * linhas JSON em ~/.local/share/opencode/voz-pt-debug.log (ou
 * $VOZ_PT_DEBUG_LOG). A GUI chama via RPC `debugLog`; o servidor registra
 * os próprios eventos de streaming. Nunca bloqueia o fluxo.
 */
function writeDebug(source, event, data) {
  const file =
    process.env.VOZ_PT_DEBUG_LOG || path.join(os.homedir(), '.local', 'share', 'opencode', 'voz-pt-debug.log')
  const line = JSON.stringify({ ts: new Date().toISOString(), source, event, data: data ?? {} }) + '\n'
  void mkdir(path.dirname(file), { recursive: true })
    .then(() => appendFile(file, line))
    .catch(() => {})
}

/**
 * Sessões de streaming compartilhadas entre instâncias do plugin no mesmo
 * processo do servidor: durante a montagem de uma sessão nova, `streamStart`
 * e `streamPush` podem cair em instâncias/locações diferentes; com mapa por
 * instância, o push devolvia `no_session` e o ditado caía sem gerar texto.
 * Um único timer de limpeza por processo (globalThis, à prova de módulo
 * carregado por caminhos diferentes).
 */
const sharedStreamSessions = (() => {
  const g = /** @type {any} */ (globalThis)
  if (!g.__vozPtStreamSessions) {
    g.__vozPtStreamSessions = { sessions: new Map(), idleMs: 120_000, timer: null }
  }
  return g.__vozPtStreamSessions
})()

export default Plugin.define({
  id: 'voz-pt',
  async setup(ctx) {
    const config = normalizeConfig(ctx.options ?? {})
    const logger = {
      debug: (...args) => console.log('[voz-pt]', ...args),
      warn: (...args) => console.warn('[voz-pt]', ...args),
      error: (...args) => console.error('[voz-pt]', ...args),
    }
    const manager = new ModelManager({ dataRoot: config.dataRoot, logger })
    const engine = new WhisperEngine({ logger })
    const streaming = new StreamingEngine({ logger })

    // --- Ditado ao vivo (GUI): espelho do stream-route do DSH via RPC ---
    // Mapa compartilhado entre instâncias (ver sharedStreamSessions acima).
    const sessions = sharedStreamSessions.sessions
    sharedStreamSessions.idleMs = config.streamingIdleMs
    const debugEnabled = /** @type {any} */ (ctx.options)?.debug === true
    const serverDebug = (event, data) => {
      if (debugEnabled) writeDebug('server', event, { loc: ctx.location?.directory, ...data })
    }

    // --- Pré-carregamento (warm-up) do ditado -----------------------------
    // O modelo Zipformer (~149 MB) e o recognizer sherpa-onnx são carregados
    // na primeira chamada a `streamStart`, que no Windows é lenta. Aqui fazemos
    // isso em background já na ativação do plugin: download/verificação do
    // modelo + recognizer em memória. O clique no botão PT só cria uma sessão
    // (barato) e fica vermelho/gravando de imediato.
    // `void` + try/catch: o aquecimento nunca bloqueia nem derruba o setup.
    let warmupCancelled = false
    if (config.preloadStreaming && config.streamingEnabled) {
      void (async () => {
        try {
          manager.prepare(config.streamingModel)
          await manager.settled()
          if (warmupCancelled) return
          const files = await manager.ensureReady(config.streamingModel)
          if (!files || warmupCancelled) return
          await streaming.preload(files, Math.min(4, config.threads))
          if (warmupCancelled) return
          serverDebug('preload.ready')
          logger.debug('[voz-pt] modelo streaming pré-carregado — botão PT pronto para uso instantâneo')
        } catch (error) {
          serverDebug('preload.error', { error: String(error?.message ?? error) })
          logger.warn(`[voz-pt] falha ao pré-carregar o modelo streaming: ${error?.message ?? error}`)
        }
      })()
    }

    if (!sharedStreamSessions.timer) {
      sharedStreamSessions.timer = setInterval(() => {
        const now = Date.now()
        for (const [id, s] of sessions) {
          if (now - s.lastUsed > sharedStreamSessions.idleMs) sessions.delete(id)
        }
      }, 15_000)
      sharedStreamSessions.timer.unref?.()
    }

    const rpcRegistration = await ctx.rpc.register(VozPt, {
      streamPrepare: async () => {
        manager.prepare(config.streamingModel)
        const s = manager.state(config.streamingModel)
        return { state: s.state, progressBytes: s.progressBytes, totalBytes: s.totalBytes, ...(s.error ? { error: s.error } : {}) }
      },
      streamStart: async () => {
        if (!config.streamingEnabled) return { status: 'disabled', error: 'Ditado ao vivo desativado nas opções do plugin.' }
        const files = await manager.ensureReady(config.streamingModel)
        if (files === null) {
          manager.prepare(config.streamingModel)
          return { status: 'preparing' }
        }
        try {
          const session = await streaming.createSession(
            { encoder: files.encoder, decoder: files.decoder, joiner: files.joiner, tokens: files.tokens },
            Math.min(4, config.threads),
          )
          const streamId = randomUUID()
          sessions.set(streamId, { ...session, createdAt: Date.now(), lastUsed: Date.now(), pushCount: 0 })
          serverDebug('streamStart.ready', { streamId: streamId.slice(0, 8) })
          return { status: 'ready', streamId }
        } catch (error) {
          return { status: 'error', error: String(error?.message ?? error) }
        }
      },
      streamPush: async (input, context) => {
        const session = sessions.get(input.streamId)
        if (!session) {
          serverDebug('streamPush.no_session', { streamId: String(input.streamId).slice(0, 8) })
          return context.error('no_session', 'Sessão de ditado expirada.', { streamId: input.streamId })
        }
        session.lastUsed = Date.now()
        if (session.lastUsed - session.createdAt > config.streamingMaxSeconds * 1000) {
          sessions.delete(input.streamId)
          serverDebug('streamPush.max_seconds', { streamId: String(input.streamId).slice(0, 8) })
          return context.error('no_session', 'Tempo máximo de ditado atingido.', { streamId: input.streamId })
        }
        const buffer = Buffer.from(input.audioBase64 ?? '', 'base64')
        if (buffer.length === 0 || buffer.length % 2 !== 0) return { text: '', endpoint: false }
        const result = streaming.feed(session, pcm16ToFloat32(buffer))
        session.pushCount = (session.pushCount ?? 0) + 1
        if (session.pushCount <= 3) {
          serverDebug('streamPush.ok', { n: session.pushCount, textLen: result.text.length, endpoint: result.endpoint })
        }
        return { text: result.text, endpoint: result.endpoint }
      },
      streamStop: async (input, context) => {
        const session = sessions.get(input.streamId)
        if (!session) {
          serverDebug('streamStop.no_session', { streamId: String(input.streamId).slice(0, 8) })
          return context.error('no_session', 'Sessão de ditado expirada.', { streamId: input.streamId })
        }
        sessions.delete(input.streamId)
        if (input.audioBase64) {
          const buffer = Buffer.from(input.audioBase64, 'base64')
          if (buffer.length % 2 === 0 && buffer.length > 0) streaming.feed(session, pcm16ToFloat32(buffer))
        }
        const text = streaming.flush(session)
        serverDebug('streamStop.ok', { textLen: text.length, pushes: session.pushCount ?? 0 })
        return { text }
      },
      debugLog: async (input) => {
        if (debugEnabled) {
          writeDebug('gui', String(input.event).slice(0, 200), input.data ?? {})
        }
        return { ok: debugEnabled }
      },
    })

    await ctx.tool.transform((editor) => {
      editor.namespace({
        name: 'voz_pt',
        description: 'Ditado/transcrição de áudio em português brasileiro, 100% local (Whisper via sherpa-onnx).',
      })
      editor.add({
        name: 'transcrever_audio',
        description:
          'Transcreve um arquivo de áudio WAV (qualquer sampleRate/canais; convertido p/ mono 16 kHz) para texto em pt-BR, localmente. ' +
          'Na primeira vez baixa o modelo Whisper (≈375 MB o small-int8) para ~/.dsh/voz-pt — pode demorar. ' +
          'Retorna somente o texto transcrito (vazio = sem fala detectada).',
        input: {
          type: 'object',
          properties: {
            audioPath: { type: 'string', description: 'Caminho do arquivo .wav (absoluto ou relativo ao workspace).' },
            model: {
              type: 'string',
              enum: WHISPER_MODELS,
              description: `Modelo Whisper (padrão: ${config.model}). small-int8 = mais preciso, base-int8 = mais rápido.`,
            },
          },
          required: ['audioPath'],
          additionalProperties: false,
        },
        options: { namespace: 'voz_pt' },
        execute: async (input, context) => {
          const model = WHISPER_MODELS.includes(input.model) ? input.model : config.model
          const audioPath = path.isAbsolute(input.audioPath)
            ? input.audioPath
            : path.join(ctx.location.directory, input.audioPath)

          await ctx.permission?.assert?.({
            sessionID: context.sessionID,
            agent: context.agent,
            source: { type: 'tool', messageID: context.messageID, id: context.id },
            action: 'voz-pt transcrever áudio',
            resources: [audioPath],
          })

          const info = await stat(audioPath).catch(() => {
            throw new Error(`Arquivo de áudio não encontrado: ${audioPath}`)
          })
          if (info.size === 0) throw new Error('Arquivo de áudio vazio.')
          if (info.size > config.maxAudioBytes) {
            throw new Error(
              `Áudio grande demais (${(info.size / 1048576).toFixed(1)} MB > ${config.maxAudioBytes / 1048576} MB). Divida a gravação ou aumente maxAudioBytes nas opções do plugin.`,
            )
          }

          const progress = async (status) => {
            try { await context.progress?.({ status }) } catch { /* progresso é opcional */ }
          }

          await progress(`Preparando modelo Whisper ${model} (≈${Math.round(modelTotalBytes(model) / 1048576)} MB na 1ª vez)…`)
          manager.prepare(model)
          await manager.settled()
          const state = manager.state(model)
          if (state.state !== 'ready') {
            throw new Error(state.error ?? `Modelo ${model} não ficou pronto (estado: ${state.state}). Tente de novo.`)
          }
          const files = await manager.ensureReady(model)
          if (!files) throw new Error(`Arquivos do modelo ${model} sumiram de ${config.dataRoot}. Rode a transcrição de novo.`)

          await progress('Lendo e convertendo o áudio para mono 16 kHz…')
          const decoded = decodeWaveFlexible(await readFile(audioPath))

          await progress('Transcrevendo (Whisper local, pt-BR)…')
          const timeout = new AbortController()
          const timer = setTimeout(() => timeout.abort(new Error(`Timeout de ${config.timeoutMs} ms na transcrição.`)), config.timeoutMs)
          const signal = context.signal && !context.signal.aborted ? AbortSignal.any([context.signal, timeout.signal]) : timeout.signal
          let result
          try {
            result = await engine.transcribe({
              samples: decoded.samples,
              durationSeconds: decoded.durationSeconds,
              files: { encoder: files.encoder, decoder: files.decoder, tokens: files.tokens },
              model,
              threads: config.threads,
              signal,
            })
          } finally {
            clearTimeout(timer)
          }
          await progress('Transcrição concluída.')
          return { content: result.text || '' }
        },
      })
    })

    return async () => {
      warmupCancelled = true
      // Não limpar o mapa/timer compartilhados: outras instâncias do mesmo
      // processo podem estar com sessões de ditado ativas neles.
      await rpcRegistration.dispose()
      await streaming.dispose()
      await engine.dispose()
      await manager.dispose()
    }
  },
})
