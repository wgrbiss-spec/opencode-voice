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
import { readFile, stat } from 'node:fs/promises'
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
    const sessions = new Map()
    const cleanup = setInterval(() => {
      const now = Date.now()
      for (const [id, s] of sessions) if (now - s.lastUsed > config.streamingIdleMs) sessions.delete(id)
    }, 15_000)
    cleanup.unref?.()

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
          sessions.set(streamId, { ...session, createdAt: Date.now(), lastUsed: Date.now() })
          return { status: 'ready', streamId }
        } catch (error) {
          return { status: 'error', error: String(error?.message ?? error) }
        }
      },
      streamPush: async (input, context) => {
        const session = sessions.get(input.streamId)
        if (!session) return context.error('no_session', 'Sessão de ditado expirada.', { streamId: input.streamId })
        session.lastUsed = Date.now()
        if (session.lastUsed - session.createdAt > config.streamingMaxSeconds * 1000) {
          sessions.delete(input.streamId)
          return context.error('no_session', 'Tempo máximo de ditado atingido.', { streamId: input.streamId })
        }
        const buffer = Buffer.from(input.audioBase64 ?? '', 'base64')
        if (buffer.length === 0 || buffer.length % 2 !== 0) return { text: '', endpoint: false }
        const result = streaming.feed(session, pcm16ToFloat32(buffer))
        return { text: result.text, endpoint: result.endpoint }
      },
      streamStop: async (input, context) => {
        const session = sessions.get(input.streamId)
        if (!session) return context.error('no_session', 'Sessão de ditado expirada.', { streamId: input.streamId })
        sessions.delete(input.streamId)
        if (input.audioBase64) {
          const buffer = Buffer.from(input.audioBase64, 'base64')
          if (buffer.length % 2 === 0 && buffer.length > 0) streaming.feed(session, pcm16ToFloat32(buffer))
        }
        return { text: streaming.flush(session) }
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
      clearInterval(cleanup)
      sessions.clear()
      await rpcRegistration.dispose()
      await streaming.dispose()
      await engine.dispose()
      await manager.dispose()
    }
  },
})
