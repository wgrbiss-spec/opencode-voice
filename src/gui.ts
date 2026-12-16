/**
 * GUI do opencode-voz-pt: botão "Ditar PT" sobre o composer com ditado ao
 * vivo em pt-BR, no mesmo espírito do dsh-voz-pt no DeepSeek Harness.
 *
 * - Janela (`setup`): `ComposerPill` clicável acima do composer; captura o
 *   microfone (getUserMedia + ScriptProcessor), reamostra p/ 16 kHz e manda
 *   blocos PCM16 (~200 ms) ao servidor via RPC (`streamPush`), que roda o
 *   Zipformer streaming. Cada hipótese parcial/fim de frase é escrita no
 *   rascunho com `composer.setText` (ou `insert`, se o usuário editar no
 *   meio). Nada é enviado automaticamente.
 * - Processo main (`main`): libera a permissão `media` da sessão do
 *   Electron para o `getUserMedia` funcionar na janela.
 *
 * Build oficial com o preset `@opencode/plugin/gui/vite`
 * (`npm run build:gui` -> `dist/gui-experimental.cjs`).
 */
import { Plugin, ComposerPill, Command } from '@opencode/plugin/gui'
import { Rpc } from '@opencode/plugin/rpc'
import { createSignal, createEffect } from 'solid-js'
import * as electron from 'electron'

// Espelho de `../rpc.js` (o bundle da GUI não importa arquivos do pacote).
const empty = { type: 'object', properties: {}, required: [], additionalProperties: false }
const VozPt = Rpc.define({
  id: 'voz-pt',
  methods: {
    streamPrepare: {
      input: empty,
      output: {
        type: 'object',
        properties: {
          state: { type: 'string' },
          progressBytes: { type: 'number' },
          totalBytes: { type: 'number' },
          error: { type: 'string' },
        },
        required: ['state', 'progressBytes', 'totalBytes'],
        additionalProperties: false,
      },
    },
    streamStart: {
      input: empty,
      output: {
        type: 'object',
        properties: { status: { type: 'string' }, streamId: { type: 'string' }, error: { type: 'string' } },
        required: ['status'],
        additionalProperties: false,
      },
    },
    streamPush: {
      input: {
        type: 'object',
        properties: { streamId: { type: 'string' }, audioBase64: { type: 'string' } },
        required: ['streamId', 'audioBase64'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: { text: { type: 'string' }, endpoint: { type: 'boolean' } },
        required: ['text', 'endpoint'],
        additionalProperties: false,
      },
      errors: {
        no_session: {
          type: 'object',
          properties: { streamId: { type: 'string' } },
          required: ['streamId'],
          additionalProperties: false,
        },
      },
    },
    streamStop: {
      input: {
        type: 'object',
        properties: { streamId: { type: 'string' }, audioBase64: { type: 'string' } },
        required: ['streamId'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: { text: { type: 'string' } },
        required: ['text'],
        additionalProperties: false,
      },
      errors: {
        no_session: {
          type: 'object',
          properties: { streamId: { type: 'string' } },
          required: ['streamId'],
          additionalProperties: false,
        },
      },
    },
    debugLog: {
      input: {
        type: 'object',
        properties: {
          event: { type: 'string' },
          data: { type: 'object', additionalProperties: true },
        },
        required: ['event'],
        additionalProperties: false,
      },
      output: {
        type: 'object',
        properties: { ok: { type: 'boolean' } },
        required: ['ok'],
        additionalProperties: false,
      },
    },
  },
  events: {},
})

const MIC_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none"><path d="M8 1.5a2.5 2.5 0 0 1 2.5 2.5v3a2.5 2.5 0 0 1-5 0V4A2.5 2.5 0 0 1 8 1.5Z" stroke="currentColor" stroke-width="1.3"/><path d="M3.5 7a4.5 4.5 0 0 0 9 0M8 12.5v2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`

// Ícone do botão inline no DOM: tamanho explícito (sem isso o flex encolhe o
// SVG para zero e só aparece o texto "PT").
const INLINE_MIC_ICON = `<svg width="16" height="16" viewBox="0 0 16 16" style="display:block;flex:none" aria-hidden="true"><rect x="6" y="1.3" width="4" height="7.2" rx="2" fill="currentColor"/><path d="M3.4 7a4.6 4.6 0 0 0 9.2 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><rect x="7.35" y="11.2" width="1.3" height="2.4" fill="currentColor"/><rect x="5.4" y="13.7" width="5.2" height="1.2" rx="0.6" fill="currentColor"/></svg>`

const CHUNK_SAMPLES = 3200 // 200 ms a 16 kHz

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  return btoa(binary)
}
function pcm16(samples: Float32Array) {
  const buffer = new ArrayBuffer(samples.length * 2)
  const view = new DataView(buffer)
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(i * 2, Math.round(value * 32767), true)
  }
  return new Uint8Array(buffer)
}
function downsample(input: Float32Array, inputRate: number, outputRate: number) {
  if (inputRate === outputRate) return input
  const ratio = inputRate / outputRate
  const length = Math.max(1, Math.floor(input.length / ratio))
  const output = new Float32Array(length)
  for (let i = 0; i < length; i += 1) {
    const start = Math.floor(i * ratio)
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)))
    let sum = 0
    for (let j = start; j < end; j += 1) sum += input[j]
    output[i] = sum / (end - start)
  }
  return output
}
function joinText(left: string, right: string) {
  const a = (left ?? '').trim()
  const b = (right ?? '').trim()
  if (!a) return b
  if (!b) return a
  return a + ' ' + b
}
function errorText(error: unknown) {
  if (!error) return 'Falha no ditado.'
  const e = error as { name?: string; message?: string }
  if (e.name === 'NotAllowedError') return 'Permissão do microfone negada.'
  if (e.name === 'NotFoundError') return 'Nenhum microfone encontrado.'
  return e.message || String(error)
}

type Dictation = {
  composer: any
  base: string
  lastWritten: string
  committed: string
  partial: string
  mode: 'replace' | 'insert'
  streamId: string | null
  queue: string[]
  draining: boolean
  drainPromise: Promise<void> | null
  stopped: boolean
  discarding: boolean
  restarted: boolean
  baseline: string
  startedAt: number
  watchTimer: ReturnType<typeof setInterval> | null
  audio: any
  sampleBuffer: Float32Array
  sampleLength: number
}

function windowSetup(ctx: any) {
  const [phase, setPhase] = createSignal<'idle' | 'preparing' | 'recording' | 'stopping'>('idle')
  const [partial, setPartial] = createSignal('')
  const [progress, setProgress] = createSignal(0)
  const [inlineReady, setInlineReady] = createSignal(false)
  let current: Dictation | null = null
  let starting = false
  // Composer capturado do `show` da pílula: na sessão nova (antes da primeira
  // mensagem) `ctx.screen.current()` ainda não existe, mas o host já entrega
  // o composer certo nesta chamada — é ele que habilita ditar desde a 1ª frase.
  let activeComposer: any = null
  let lastCapturedComposer: any = null
  let activeServerId: string | null = null
  let activeDirectory: string | null = null
  let activeSessionId: string | null = null

  const rpc = () => ctx.client.rpc(VozPt)

  // Diagnóstico do ditado (options.debug): eventos via RPC debugLog para
  // ~/.local/share/opencode/voz-pt-debug.log no servidor. Silencioso se off.
  const DEBUG = ctx.options?.debug === true
  const setupGen = (() => {
    if (typeof window === 'undefined') return 0
    const w = window as unknown as { __vozPtSetupGen?: number }
    w.__vozPtSetupGen = (w.__vozPtSetupGen ?? 0) + 1
    return w.__vozPtSetupGen
  })()
  let pushLogCount = 0
  function dbg(event: string, data: Record<string, unknown> = {}) {
    if (!DEBUG) return
    try {
      void (rpc() as any)
        .debugLog({ event, data: { gen: setupGen, ...data } })
        .catch(() => {})
    } catch {
      // diagnóstico nunca derruba o ditado
    }
  }
  dbg('setup', {
    screenCurrent: Boolean(ctx.screen?.current?.()),
    sessionId: ctx.sessions?.current?.()?.id ?? null,
  })

  function resolveComposer() {
    return ctx.screen.current()?.composer ?? activeComposer
  }

  /**
   * Migração de composer: na sessão nova, a tela real monta segundos depois
   * e o objeto do composer muda (o antigo zera o texto, o que parecia um
   * envio e desligava o ditado). Ao trocar, adota o composer vivo e
   * reescreve nele o que já foi ditado, sem parar a gravação.
   * @returns {boolean} true se migrou nesta chamada
   */
  function migrateComposer(s: Dictation) {
    const live = resolveComposer()
    if (!live || live === s.composer) return false
    s.composer = live
    activeComposer = live
    const currentText = live.text()
    const dictated = joinText(s.committed, s.partial)
    if (dictated && !currentText.includes(dictated)) {
      const merged = joinText(currentText, dictated)
      live.setText(merged)
      s.lastWritten = merged
      s.baseline = merged
    } else {
      s.lastWritten = currentText
      s.baseline = currentText
    }
    s.base = currentText
    dbg('migrate-composer', { textLen: currentText.length })
    return true
  }

  // Rolagem automática do editor do composer para o fim do texto enquanto o
  // ditado cresce (o host rola por dentro; sem isso o texto transcrito fica
  // escondido abaixo da barra de rolagem). Só ajusta scrollTop — nunca
  // observa mutações — e é chamado após cada escrita no rascunho.
  function findComposerEditor(): HTMLElement | null {
    if (typeof document === 'undefined') return null
    try {
      const btn = document.querySelector('button[data-voz-pt="1"]')
      let node: Element | null = btn?.parentElement ?? document.body
      for (let depth = 0; depth < 8 && node; depth++) {
        const editor = node.querySelector?.('[contenteditable="true"], [role="textbox"], textarea')
        if (editor) return editor as HTMLElement
        node = node.parentElement
      }
      return (document.querySelector('[contenteditable="true"]') as HTMLElement | null) ?? null
    } catch {
      return null
    }
  }

  function scrollComposerToEnd() {
    const editor = findComposerEditor()
    if (!editor) return
    const scroll = (el: Element | null) => {
      const he = el as HTMLElement | null
      if (!he) return
      try {
        if (he.scrollHeight > he.clientHeight + 1) he.scrollTop = he.scrollHeight
      } catch {
        // elemento sem rolagem
      }
    }
    scroll(editor)
    let node: Element | null = editor.parentElement
    for (let depth = 0; depth < 6 && node && node !== document.body; depth++) {
      scroll(node)
      node = node.parentElement
    }
  }

  function keepEndVisible() {
    try {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          scrollComposerToEnd()
          requestAnimationFrame(scrollComposerToEnd)
        })
      } else if (typeof setTimeout === 'function') {
        setTimeout(scrollComposerToEnd, 0)
      }
    } catch {
      // sem DOM disponível
    }
  }

  function writeDraft(s: Dictation) {
    if (migrateComposer(s)) return
    if (s.mode !== 'replace') return
    const text = joinText(s.base, joinText(s.committed, s.partial))
    const currentText = s.composer.text()
    if (currentText !== s.lastWritten) {
      // Rascunho esvaziado = envio do usuário: para na hora, sem restaurar
      // nem escrever nada no rascunho novo (o texto já foi enviado).
      if (currentText === '' && s.lastWritten !== '') {
        stopForSend(s)
        return
      }
      s.mode = 'insert' // usuário editou durante o ditado: não sobrescreve mais
      s.baseline = currentText
      return
    }
    s.composer.setText(text)
    s.lastWritten = text
    s.baseline = text
    keepEndVisible()
  }

  /** Envio detectado (rascunho zerado pelo host): encerra e descarta o áudio em fila. */
  function stopForSend(s: Dictation) {
    if (s.stopped) return
    dbg('stop-for-send', { elapsedMs: Date.now() - s.startedAt, committedLen: s.committed.length, partialLen: s.partial.length })
    s.stopped = true
    s.discarding = true
    s.queue.length = 0
    if (s.watchTimer) clearInterval(s.watchTimer)
    s.watchTimer = null
    cleanupAudio(s)
    if (s.streamId) void rpc().streamStop({ streamId: s.streamId, audioBase64: '' }).catch(() => {})
    if (current === s) current = null
    setPhase('idle')
    setPartial('')
  }

  function onResult(s: Dictation, text: string, endpoint: boolean) {
    if (s.stopped) return
    if (s.mode === 'insert') {
      if (endpoint && text.trim()) {
        s.composer.insert(text.trim() + ' ')
        s.baseline = s.composer.text()
        // Mantém o fim do texto visível na rolagem interna do editor do host.
        try { s.composer.focus() } catch { /* sem foco disponível */ }
        keepEndVisible()
      }
      return
    }
    if (endpoint) {
      s.committed = joinText(s.committed, text)
      s.partial = ''
    } else {
      s.partial = text
    }
    setPartial(s.partial)
    writeDraft(s)
    if (endpoint) {
      try { s.composer.focus() } catch { /* sem foco disponível */ }
      keepEndVisible()
    }
  }

  /**
   * Drena a fila de áudio para o servidor. Se um drain já está em voo,
   * devolve A PROMISSE dele (em vez de retornar na hora): stop() aguarda o
   * drain real terminar. O retorno imediato antigo fazia o `while` de stop()
   * girar em microtasks sem fim (a resposta do push em voo nunca era
   * processada) e congelava o app ao parar o ditado.
   */
  function drain(s: Dictation): Promise<void> {
    if (s.draining) return s.drainPromise ?? Promise.resolve()
    s.draining = true
    const run = async () => {
    try {
      while (s.queue.length > 0 && !s.discarding) {
        const chunk = s.queue.shift()!
        try {
          const result = await rpc().streamPush({ streamId: s.streamId!, audioBase64: chunk })
          if (pushLogCount < 3) {
            pushLogCount += 1
            dbg('push-result', { n: pushLogCount, textLen: result.text.length, endpoint: result.endpoint })
          }
          if (!s.stopped) onResult(s, result.text, result.endpoint)
        } catch (error) {
          const message = String((error as any)?.message ?? error ?? '')
          const lostSession = message.includes('no_session') || message.includes('Sessão de ditado')
          dbg('push-error', { message, lostSession })
          if (!lostSession || s.restarted || s.stopped) throw error
          // Sessão de streaming perdida (troca de instância/locação ou restart
          // do servidor no meio): abre uma nova e reenvia o bloco, em vez de
          // encerrar o ditado sem texto.
          s.restarted = true
          const started = await rpc().streamStart({})
          if (started.status !== 'ready' || !started.streamId) throw error
          s.streamId = started.streamId
          s.queue.unshift(chunk)
        }
      }
    } catch (error) {
      if (!s.stopped) fail(s, error)
    } finally {
      s.draining = false
      s.drainPromise = null
    }
    }
    s.drainPromise = run()
    return s.drainPromise
  }

  function fail(s: Dictation, error: unknown) {
    s.stopped = true
    dbg('fail', { error: errorText(error) })
    if (s.watchTimer) clearInterval(s.watchTimer)
    s.watchTimer = null
    cleanupAudio(s)
    ctx.toast.show({ variant: 'error', title: 'Ditado interrompido', description: errorText(error) })
    if (current === s) current = null
    setPhase('idle')
    setPartial('')
  }

  function cleanupAudio(s: Dictation) {
    try { s.audio?.processor?.disconnect() } catch { /* noop */ }
    try { s.audio?.source?.disconnect() } catch { /* noop */ }
    try { s.audio?.stream?.getTracks().forEach((t: any) => t.stop()) } catch { /* noop */ }
    try { s.audio?.ctx?.close() } catch { /* noop */ }
    s.audio = null
  }

  async function ensureStream(s: Dictation) {
    for (;;) {
      if (s.stopped) throw new Error('cancelado')
      const started = await rpc().streamStart({})
      if (started.status === 'ready') return started.streamId!
      if (started.status === 'error') throw new Error(started.error || 'Falha ao iniciar o ditado.')
      if (started.status === 'disabled') throw new Error(started.error || 'Ditado desativado.')
      setPhase('preparing')
      const state = await rpc().streamPrepare({})
      if (state.totalBytes > 0) setProgress(state.progressBytes / state.totalBytes)
      if (state.state === 'error') throw new Error(state.error || 'Falha ao baixar o modelo de voz.')
      if (state.state === 'ready') continue
      await sleep(1500)
    }
  }

  async function start() {
    if (starting) return
    starting = true
    try {
    let composer = resolveComposer()
    if (!ctx.screen.current()?.composer) {
      // Sessão nova (Home/draft): a tela da sessão ainda não montou e as
      // escritas no composer provisório não vingam (draft nunca carrega).
      // Cria a sessão e roteia a janela para ela antes de gravar, para a
      // primeira mensagem já nascer ditada numa sessão real.
      // Sessão recém-aberta ainda montando: aguarda a tela dela em vez de
      // criar outra sessão (o usuário quer ditar na conversa que abriu).
      // Se a aba ativa é um rascunho de conversa nova, não há sessão de API
      // para esperar: cria a sessão direto (sem fase de carregamento aqui —
      // o áudio é carregado uma única vez, depois de a sessão abrir).
      const tabsBefore = ctx.tabs?.list?.() ?? []
      const draftTab = tabsBefore.find((t: any) => t?.active && !t.session)
      if (!draftTab) {
        // Sessão recém-aberta ainda montando: aguarda a tela dela um pouco.
        for (let i = 0; i < 24 && !ctx.screen.current()?.composer; i++) {
          if (i >= 8 && !ctx.sessions?.current?.()) break
          await sleep(150)
        }
      }
      composer = resolveComposer()
      const hasSession = Boolean(ctx.sessions?.current?.())
      dbg('start-no-session-screen', { hasActiveComposer: Boolean(composer), hasSession, tabs: tabsBefore.length, draftTab: Boolean(draftTab) })
      try {
        if (!hasSession) {
        const serverId = activeServerId ?? ctx.servers?.list?.()[0]?.id ?? null
        const created = await ctx.client?.session?.create?.(
          activeDirectory ? { location: { directory: activeDirectory } } : {},
        )
        const newId = created?.id
        if (serverId && newId) {
          // Ordem correta (sugestão do usuário): a aba de rascunho da conversa
          // nova já está anotada em `draftTab.key`; abre a sessão criada com
          // foco, espera ELA ficar ativa e só então fecha a aba anotada.
          // Fechar a aba anotada antes de a nova ficar ativa fazia o app cair
          // na aba anterior (a conversa errada) e o ditado ia parar nela.
          ctx.tabs?.open({ server: serverId, id: newId }, { focus: true })
          dbg('session-created-opened', { sessionId: newId, draftTabKey: draftTab?.key ?? null })
          let activeNew = false
          for (let i = 0; i < 40; i++) {
            activeNew = Boolean(ctx.screen.current()?.composer && ctx.sessions?.current?.()?.id === newId)
            if (activeNew) break
            await sleep(150)
          }
          if (activeNew && draftTab?.key) {
            try {
              const stillOpen = (ctx.tabs?.list?.() ?? []).some((t: any) => t?.key === draftTab.key)
              if (stillOpen) ctx.tabs?.close?.(draftTab.key)
            } catch { /* aba já fechada */ }
            // Se fechar a aba anotada tirar o foco da sessão nova, refoca-a.
            await sleep(120)
            if (ctx.sessions?.current?.()?.id !== newId) {
              const newTab = (ctx.tabs?.list?.() ?? []).find((t: any) => t?.session?.id === newId)
              if (newTab?.key) {
                try { ctx.tabs?.focus?.(newTab.key) } catch { /* aba já fechada */ }
              }
              for (let i = 0; i < 20; i++) {
                if (ctx.screen.current()?.composer && ctx.sessions?.current?.()?.id === newId) break
                await sleep(150)
              }
            }
          }
          activeNew = Boolean(ctx.screen.current()?.composer && ctx.sessions?.current?.()?.id === newId)
          dbg('session-active-check', { newId, activeId: ctx.sessions?.current?.()?.id ?? null, activeNew, closedDraftTab: Boolean(draftTab?.key) })
          // Só dita se a sessão ativa for mesmo a criada — nunca na conversa errada.
          composer = activeNew ? resolveComposer() : null
        }
        }
      } catch (error) {
        dbg('session-create-failed', { error: errorText(error) })
      }
    }
    dbg('start', {
      viaScreen: Boolean(ctx.screen.current()?.composer),
      sessionId: ctx.sessions?.current?.()?.id ?? null,
      pending: ctx.sessions?.current?.()?.pending ?? null,
    })
    if (!composer) {
      setPhase('idle')
      ctx.toast.show({ variant: 'error', title: 'Sem composer', description: 'Abra uma sessão para ditar.' })
      return
    }
    const base = composer.text()
    const s: Dictation = {
      composer,
      base,
      lastWritten: base,
      committed: '',
      partial: '',
      mode: 'replace',
      streamId: null,
      queue: [],
      draining: false,
      drainPromise: null,
      stopped: false,
      discarding: false,
      restarted: false,
      baseline: base,
      startedAt: Date.now(),
      watchTimer: null,
      audio: null,
      sampleBuffer: new Float32Array(CHUNK_SAMPLES),
      sampleLength: 0,
    }
    current = s
    setPhase('preparing')
    setProgress(0)
    try {
      s.streamId = await ensureStream(s)
      dbg('stream-ready', { streamId: String(s.streamId).slice(0, 8) })
      if (s.stopped) return
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      })
      if (s.stopped) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      const audioCtx = new AudioContext()
      const source = audioCtx.createMediaStreamSource(stream)
      const processor = audioCtx.createScriptProcessor(4096, 1, 1)
      const sink = audioCtx.createGain()
      sink.gain.value = 0
      source.connect(processor)
      processor.connect(sink)
      sink.connect(audioCtx.destination)
      s.audio = { ctx: audioCtx, stream, source, processor }
      processor.onaudioprocess = (event: AudioProcessingEvent) => {
        if (s.stopped) return
        const samples = downsample(event.inputBuffer.getChannelData(0), audioCtx.sampleRate, 16000)
        let offset = 0
        while (offset < samples.length) {
          const take = Math.min(CHUNK_SAMPLES - s.sampleLength, samples.length - offset)
          s.sampleBuffer.set(samples.subarray(offset, offset + take), s.sampleLength)
          s.sampleLength += take
          offset += take
          if (s.sampleLength === CHUNK_SAMPLES) {
            s.queue.push(bytesToBase64(pcm16(s.sampleBuffer)))
            s.sampleLength = 0
            void drain(s)
          }
        }
      }
      dbg('recording')
      setPhase('recording')
      // Vigia do envio: se o host zerar o rascunho (clique em enviar/Enter),
      // encerra o ditado em até ~250 ms e descarta o áudio em fila — sem
      // escrever no rascunho novo. Só volta a ditar no próximo clique.
      s.watchTimer = setInterval(() => {
        if (s.stopped) return
        if (migrateComposer(s)) return
        const text = s.composer.text()
        const expected = s.mode === 'replace' ? s.lastWritten : s.baseline
        if (text === expected) return
        if (text === '' && expected !== '') {
          stopForSend(s)
        } else if (s.mode === 'replace') {
          dbg('watcher-edit-switch', { textLen: text.length })
          s.mode = 'insert'
          s.baseline = text
        }
      }, 250)
      composer.focus()
    } catch (error) {
      if (!s.stopped) fail(s, error)
    }
    } finally {
      starting = false
    }
  }

  async function stop(reason = 'toggle') {
    const s = current
    if (!s) return
    dbg('stop', { reason, elapsedMs: Date.now() - s.startedAt, committedLen: s.committed.length })
    current = null
    s.stopped = true
    if (s.watchTimer) clearInterval(s.watchTimer)
    s.watchTimer = null
    setPhase('stopping')
    cleanupAudio(s)
    try {
      // drain() devolve a promessa do drain em voo: o await espera o push real
      // terminar (a resposta chega via macrotask) em vez de girar em
      // microtasks — que era o congelamento ao parar durante um envio.
      while (s.queue.length > 0 || s.draining) await drain(s)
      let lastChunk = ''
      if (s.sampleLength > 0) lastChunk = bytesToBase64(pcm16(s.sampleBuffer.subarray(0, s.sampleLength)))
      if (s.streamId) {
        const final = await rpc().streamStop({ streamId: s.streamId, audioBase64: lastChunk })
        const finalText = (final.text || '').trim()
        // Rascunho zerado = usuário já enviou durante a parada: não reinserir
        // o texto final na caixa (o texto enviado é o que já estava nela).
        const alreadySent = s.composer.text() === ''
        if (finalText && !alreadySent) {
          if (s.mode === 'replace') {
            s.committed = joinText(s.committed, finalText)
            s.partial = ''
            const text = joinText(s.base, s.committed)
            if (s.composer.text() === s.lastWritten) {
              s.composer.setText(text)
              s.lastWritten = text
            } else {
              s.composer.insert(finalText + ' ')
            }
            keepEndVisible()
          } else {
            s.composer.insert(finalText + ' ')
            keepEndVisible()
          }
        }
      }
    } catch (error) {
      ctx.toast.show({ variant: 'error', title: 'Falha ao encerrar o ditado', description: errorText(error) })
    } finally {
      setPhase('idle')
      setPartial('')
    }
  }

  const toggle = () => {
    if (phase() === 'idle') {
      if (!starting) void start()
    } else void stop()
  }

  ctx.add(ComposerPill, {
    id: 'dictate',
    show: (input: any) => {
      const currentSession = ctx.sessions?.current?.()
      if (
        input?.screen?.composer &&
        (!currentSession || !input.session?.id || input.session.id === currentSession.id || input.session.pending)
      ) {
        activeComposer = input.screen.composer
        if (input.session?.server?.id) activeServerId = input.session.server.id
        if (input.session?.directory) activeDirectory = input.session.directory
        activeSessionId = input.session?.id ?? null
        if (lastCapturedComposer !== input.screen.composer) {
          lastCapturedComposer = input.screen.composer
          dbg('pill-capture', { sessionId: input.session?.id ?? null, pending: input.session?.pending ?? null })
        }
      }
      const runPill = () => {
        if (input?.screen?.composer) activeComposer = input.screen.composer
        if (input?.session?.id) activeSessionId = input.session.id
        if (input?.session?.server?.id) activeServerId = input.session.server.id
        if (input?.session?.directory) activeDirectory = input.session.directory
        toggle()
      }
      if (inlineReady()) return undefined // botão inline (junto ao enviar) já está no DOM
      const ph = phase()
      if (ph === 'recording') {
        const text = partial()
        return {
          icon: ctx.icons.mic,
          label: text ? `● ${text.slice(-48)}` : '● Ouvindo… (toque p/ parar)',
          tone: 'danger' as const,
          title: 'Ditado ao vivo em português — toque para parar',
          run: runPill,
        }
      }
      if (ph === 'preparing') {
        return {
          icon: ctx.icons.mic,
          label: `Baixando modelo… ${Math.round(progress() * 100)}%`,
          title: 'Ditado ao vivo — preparando o modelo (toque para cancelar)',
          run: runPill,
        }
      }
      if (ph === 'stopping') {
        return { icon: ctx.icons.mic, label: 'Encerrando…', title: 'Encerrando o ditado' }
      }
      return {
        icon: ctx.icons.mic,
        label: 'Ditar PT',
        title: 'Ditar em português ao vivo (texto no rascunho, sem enviar)',
        run: runPill,
      }
    },
  })

  ctx.add(Command, () => ({
    id: 'dictate',
    title: 'Ditar em português (ao vivo)',
    description: 'Liga/desliga o ditado por voz no composer',
    keywords: 'voz ditado microfone falar',
    run: toggle,
  }))

  // --- Botão inline ao lado do enviar -------------------------------------
  // A API GUI não tem slot dentro da fileira do composer (só ComposerPill e
  // 4 slots externos). Como recurso, injetamos um botão real no DOM logo
  // antes de cada `button[data-action="composer-submit"]` (o enviar) e o
  // recolocamos via MutationObserver quando o host re-renderiza a barra.
  // Quando ele está no lugar, a pílula some (inlineReady). Se a estrutura
  // mudar e nada for encontrado, a pílula continua como fallback.
  function styleInlineButton(btn: HTMLButtonElement, submit: Element) {
    btn.type = 'button'
    btn.setAttribute('data-voz-pt', '1')
    btn.setAttribute('aria-label', 'Ditar em português ao vivo')
    btn.title = 'Ditar em português ao vivo (texto no rascunho, sem enviar)'
    btn.innerHTML = `${INLINE_MIC_ICON}<span>PT</span>`
    const height = (submit as HTMLElement).getBoundingClientRect?.().height
    btn.style.cssText =
      'display:inline-flex;align-items:center;gap:4px;padding:0 8px;margin-right:6px;border-radius:10px;' +
      'border:1px solid transparent;background:transparent;color:inherit;font-size:12px;font-weight:600;cursor:pointer;flex:none;' +
      (height && height > 20 ? `height:${height}px;` : 'height:36px;')
    btn.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      toggle()
    })
  }

  // Anti-loop (causa do travamento): NUNCA escrever no DOM com o mesmo
  // valor — textContent gera mutação nova mesmo se igual, o que disparava
  // nosso MutationObserver em ciclo infinito via microtask e congelava o
  // renderer. Aqui só escrevemos quando o estado pintado realmente muda.
  let lastPaintKey = ''
  function paintInlineButtons() {
    if (typeof document === 'undefined') return
    const ph = phase()
    const labelText = ph === 'recording' ? '●' : ph === 'preparing' ? `${Math.round(progress() * 100)}%` : 'PT'
    const background = ph === 'recording' ? '#dc2626' : 'transparent'
    const color = ph === 'recording' ? '#fff' : 'inherit'
    const key = `${labelText}|${background}|${color}`
    if (key === lastPaintKey) return
    lastPaintKey = key
    document.querySelectorAll('button[data-voz-pt="1"]').forEach((node) => {
      const btn = node as HTMLButtonElement
      if (btn.style.background !== background) btn.style.background = background
      if (btn.style.color !== color) btn.style.color = color
      const label = btn.querySelector('span')
      if (label && label.textContent !== labelText) label.textContent = labelText
    })
  }

  let inlineDisabled = false
  let lastEnsureAt = 0
  let ensureRetry: ReturnType<typeof setTimeout> | null = null
  const ourButtons = new WeakSet<Element>()
  // Dono único do inline por janela: se global+projeto carregam a mesma GUI,
  // só a primeira instância injeta — a outra apenas esconde a própria pílula.
  const ownerToken = {}
  let ownsInline = true
  if (typeof window !== 'undefined') {
    const w = window as unknown as { __vozPtInlineOwner?: object }
    if (w.__vozPtInlineOwner) ownsInline = false
    else w.__vozPtInlineOwner = ownerToken
  }
  // Graça de inicialização: na montagem, o host pode ter vários composers em
  // cache de uma vez — inserir em todos não é briga. Só contamos reinserções
  // depois dos primeiros 5 s (host removendo repetidamente = briga de verdade).
  const graceUntil = Date.now() + 5_000
  const insertionTimes: number[] = []

  function disableInline() {
    inlineDisabled = true
    observer?.disconnect()
    if (typeof document !== 'undefined') {
      document.querySelectorAll('button[data-voz-pt="1"]').forEach((node) => node.remove())
    }
    setInlineReady(false) // pílula volta como fallback
  }

  function ensureInlineButtons() {
    if (inlineDisabled || typeof document === 'undefined') return
    if (!ownsInline) {
      if (!inlineReady()) setInlineReady(true)
      return
    }
    const now = Date.now()
    if (now - lastEnsureAt < 300) {
      // Throttled: reagenda em vez de perder a montagem do composer.
      if (!ensureRetry) {
        ensureRetry = setTimeout(() => {
          ensureRetry = null
          lastEnsureAt = 0
          ensureInlineButtons()
        }, 350)
      }
      return
    }
    lastEnsureAt = now
    // Singleton global: exatamente UM botão no documento, sempre no pai do
    // submit visível. Duplicados em pais vizinhos/órfãos de gerações
    // anteriores são removidos a cada passagem — nunca dois ao lado do enviar.
    const allSubmits = Array.from(document.querySelectorAll('button[data-action="composer-submit"]'))
    const target =
      allSubmits.find((s) => {
        const r = (s as HTMLElement).getBoundingClientRect?.()
        return r && r.width > 0 && r.height > 0
      }) ?? allSubmits[0]
    if (!target?.parentElement) return
    const parent = target.parentElement
    const existing = Array.from(document.querySelectorAll('button[data-voz-pt="1"]'))
    const mine = existing.find((b) => ourButtons.has(b))
    let inserted = 0
    if (mine && mine.parentElement === parent && mine.nextSibling === target) {
      existing.forEach((b) => {
        if (b !== mine) b.remove()
      })
    } else {
      existing.forEach((b) => b.remove())
      const btn = document.createElement('button')
      styleInlineButton(btn, target)
      parent.insertBefore(btn, target)
      ourButtons.add(btn)
      inserted = 1
      if (now > graceUntil) {
        insertionTimes.push(now)
        while (insertionTimes.length > 0 && now - insertionTimes[0] > 10_000) insertionTimes.shift()
        // Limiar alto de propósito: ditado longo faz o host re-renderizar a
        // fileira com frequência; a proteção anti-loop real é o throttle de
        // 300 ms + escrita guardada, não este contador.
        if (insertionTimes.length > 60) disableInline()
      }
    }
    if (!inlineDisabled && !inlineReady()) setInlineReady(true)
    if (!inlineDisabled) {
      if (inserted > 0) lastPaintKey = '' // botão novo precisa da pintura atual
      paintInlineButtons()
    }
  }

  if (typeof createEffect === 'function') {
    createEffect(() => {
      phase()
      partial()
      progress()
      paintInlineButtons()
    })
  }

  let observer: MutationObserver | null = null
  if (ownsInline && typeof document !== 'undefined' && typeof MutationObserver !== 'undefined' && document.body) {
    let timer: ReturnType<typeof setTimeout> | null = null
    observer = new MutationObserver((records) => {
      // Ignora mutações geradas pelo nosso próprio botão (pintura/inserção).
      const relevant = records.some((record) => {
        const target = record.target as Element
        return !(typeof target.closest === 'function' && target.closest('[data-voz-pt="1"]'))
      })
      if (!relevant || inlineDisabled) return
      // Timer (nunca microtask): reagenda no máximo a cada 200 ms, cedendo a
      // main thread para renderização e digitação entre tentativas.
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        try {
          ensureInlineButtons()
        } catch {
          // Host re-renderizando: a próxima mutação tenta de novo.
        }
      }, 200)
    })
    observer.observe(document.body, { childList: true, subtree: true })
    ensureInlineButtons()
  } else if (!ownsInline) {
    setInlineReady(true)
  }

  return () => {
    observer?.disconnect()
    if (ensureRetry) clearTimeout(ensureRetry)
    if (typeof window !== 'undefined') {
      const w = window as unknown as { __vozPtInlineOwner?: object }
      if (w.__vozPtInlineOwner === ownerToken) delete w.__vozPtInlineOwner
    }
    if (ownsInline && typeof document !== 'undefined') {
      document.querySelectorAll('button[data-voz-pt="1"]').forEach((node) => node.remove())
    }
    if (current) void stop('cleanup')
  }
}

function mainSetup(ctx: any) {
  const attach = (win: any) => {
    try {
      const ses = win.webContents.session
      const previous = typeof ses.getPermissionRequestHandler === 'function' ? ses.getPermissionRequestHandler() : undefined
      ses.setPermissionRequestHandler((webContents: any, permission: string, callback: (granted: boolean) => void) => {
        if (permission === 'media') return callback(true)
        if (previous) return previous(webContents, permission, callback)
        return callback(false)
      })
    } catch {
      // Sem permissão programável: o getUserMedia mostra o erro na janela.
    }
  }
  // `electron` é external neste bundle; na janela é um placeholder inerte e
  // este código só roda no processo main.
  void electron
  ctx.windows.list().forEach(attach)
  ctx.windows.on('open', attach)
}

export default Plugin.define({
  icons: { mic: MIC_ICON },
  i18n: {
    en: { dictate: 'Dictate in Portuguese (live)' },
    'pt-BR': { dictate: 'Ditar em português (ao vivo)' },
  },
  setup: windowSetup,
  main: mainSetup,
})
