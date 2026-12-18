/**
 * Configuração do porte OpenCode do dsh-voz-pt.
 * Opções (ctx.options / opencode.jsonc): model, dataRoot, threads, maxAudioBytes,
 * preloadStreaming (padrão true: aquece o modelo streaming na ativação).
 * dataRoot padrão reaproveita os downloads do DSH em ~/.dsh/voz-pt.
 */
import os from 'node:os'
import path from 'node:path'
import { MODEL_IDS } from './models.js'

export const DEFAULT_DATA_ROOT = path.join(os.homedir(), '.dsh', 'voz-pt')

function numberOr(value, fallback, bounds = {}) {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) return fallback
  const min = bounds.min ?? Number.NEGATIVE_INFINITY
  const max = bounds.max ?? Number.POSITIVE_INFINITY
  return Math.max(min, Math.min(max, Math.round(parsed)))
}

export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {}
  const dataRoot =
    typeof source.dataRoot === 'string' && source.dataRoot.trim() !== ''
      ? path.resolve(source.dataRoot)
      : process.env.VOZ_PT_DATA_ROOT
        ? path.resolve(process.env.VOZ_PT_DATA_ROOT)
        : DEFAULT_DATA_ROOT
  return {
    dataRoot,
    // Whisper offline (tool de arquivo).
    model: MODEL_IDS.includes(source.model) && source.model !== 'streaming-pt' ? source.model : 'small-int8',
    // Zipformer streaming (botão de ditado ao vivo na GUI).
    streamingModel: source.streamingModel === 'streaming-pt' ? 'streaming-pt' : 'streaming-pt',
    streamingEnabled: source.streamingEnabled !== false,
    // Pré-carrega o modelo streaming (download/verificação + recognizer em
    // memória) já na ativação do plugin, em background. No Windows a primera
    // carga é lenta; com isto o botão PT fica pronto para gravar de imediato.
    preloadStreaming: source.preloadStreaming !== false,
    streamingIdleMs: numberOr(source.streamingIdleMs, 120_000, { min: 10_000, max: 3_600_000 }),
    streamingMaxSeconds: numberOr(source.streamingMaxSeconds, 300, { min: 10, max: 3_600 }),
    threads: numberOr(source.threads, 4, { min: 1, max: 16 }),
    maxAudioBytes: numberOr(source.maxAudioBytes, 32 * 1024 * 1024, { min: 46 }),
    timeoutMs: numberOr(source.timeoutMs, 600_000, { min: 1_000 }),
  }
}
