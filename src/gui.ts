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
  stopped: boolean
  discarding: boolean
  baseline: string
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

  const rpc = () => ctx.client.rpc(VozPt)

  function writeDraft(s: Dictation) {
    if (s.mode !== 'replace') return
    const text = joinText(s.base, joinText(s.committed, s.partial))
    const currentText = s.composer.text()
    if (currentText !== s.lastWritten) {
      // Rascunho esvaziado = o usuário clicou enviar (ou apagou tudo): para
      // o ditado na hora, sem escrever mais nada no rascunho novo.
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
  }

  /** Envio detectado (rascunho zerado pelo host): encerra e descarta o áudio em fila. */
  function stopForSend(s: Dictation) {
    if (s.stopped) return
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
    }
  }

  async function drain(s: Dictation) {
    if (s.draining) return
    s.draining = true
    try {
      while (s.queue.length > 0 && !s.discarding) {
        const chunk = s.queue.shift()!
        const result = await rpc().streamPush({ streamId: s.streamId!, audioBase64: chunk })
        if (!s.stopped) onResult(s, result.text, result.endpoint)
      }
    } catch (error) {
      if (!s.stopped) fail(s, error)
    } finally {
      s.draining = false
    }
  }

  function fail(s: Dictation, error: unknown) {
    s.stopped = true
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
    const composer = ctx.screen.current()?.composer
    if (!composer) {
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
      stopped: false,
      discarding: false,
      baseline: base,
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
      setPhase('recording')
      // Vigia do envio: se o host zerar o rascunho (clique em enviar/Enter),
      // encerra o ditado em até ~250 ms e descarta o áudio em fila — sem
      // escrever no rascunho novo. Só volta a ditar no próximo clique.
      s.watchTimer = setInterval(() => {
        if (s.stopped) return
        const text = s.composer.text()
        const expected = s.mode === 'replace' ? s.lastWritten : s.baseline
        if (text === expected) return
        if (text === '' && expected !== '') {
          stopForSend(s)
        } else if (s.mode === 'replace') {
          s.mode = 'insert'
          s.baseline = text
        }
      }, 250)
      composer.focus()
    } catch (error) {
      if (!s.stopped) fail(s, error)
    }
  }

  async function stop() {
    const s = current
    if (!s) return
    current = null
    s.stopped = true
    if (s.watchTimer) clearInterval(s.watchTimer)
    s.watchTimer = null
    setPhase('stopping')
    cleanupAudio(s)
    try {
      while (s.queue.length > 0 || s.draining) await drain(s)
      let lastChunk = ''
      if (s.sampleLength > 0) lastChunk = bytesToBase64(pcm16(s.sampleBuffer.subarray(0, s.sampleLength)))
      if (s.streamId) {
        const final = await rpc().streamStop({ streamId: s.streamId, audioBase64: lastChunk })
        const finalText = (final.text || '').trim()
        if (finalText) {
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
          } else {
            s.composer.insert(finalText + ' ')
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
    if (phase() === 'idle') void start()
    else void stop()
  }

  ctx.add(ComposerPill, {
    id: 'dictate',
    show: () => {
      if (inlineReady()) return undefined // botão inline (junto ao enviar) já está no DOM
      const ph = phase()
      if (ph === 'recording') {
        const text = partial()
        return {
          icon: ctx.icons.mic,
          label: text ? `● ${text.slice(-48)}` : '● Ouvindo… (toque p/ parar)',
          tone: 'danger' as const,
          title: 'Ditado ao vivo em português — toque para parar',
          run: toggle,
        }
      }
      if (ph === 'preparing') {
        return {
          icon: ctx.icons.mic,
          label: `Baixando modelo… ${Math.round(progress() * 100)}%`,
          title: 'Ditado ao vivo — preparando o modelo (toque para cancelar)',
          run: toggle,
        }
      }
      if (ph === 'stopping') {
        return { icon: ctx.icons.mic, label: 'Encerrando…', title: 'Encerrando o ditado' }
      }
      return {
        icon: ctx.icons.mic,
        label: 'Ditar PT',
        title: 'Ditar em português ao vivo (texto no rascunho, sem enviar)',
        run: toggle,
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
    if (current) void stop()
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
