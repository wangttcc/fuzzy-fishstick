import { Capacitor } from '@capacitor/core'

export type AppRunMode = 'standalone' | 'lan'

export interface StandaloneAiConfig {
  deepseekApiKey: string
  deepseekBaseUrl: string
  deepseekChatModel: string
  deepseekReasonerModel: string
}

export interface RuntimeConfig {
  mode: AppRunMode
  serverUrl: string
  ai: StandaloneAiConfig
}

const RUNTIME_CONFIG_KEY = 'dteacher_runtime_config'

const DEFAULT_AI_CONFIG: StandaloneAiConfig = {
  deepseekApiKey: '',
  deepseekBaseUrl: 'https://api.deepseek.com',
  deepseekChatModel: 'deepseek-chat',
  deepseekReasonerModel: 'deepseek-reasoner',
}

type Listener = (cfg: RuntimeConfig) => void
const listeners = new Set<Listener>()

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

export function normalizeServerUrl(url: string): string {
  const trimmed = (url ?? '').trim()
  if (!trimmed) return ''
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
  return withScheme.replace(/\/+$/, '')
}

function defaultConfig(): RuntimeConfig {
  return {
    mode: isNativeApp() ? 'standalone' : 'lan',
    serverUrl: '',
    ai: { ...DEFAULT_AI_CONFIG },
  }
}

let cachedConfig: RuntimeConfig | null = null

export function getRuntimeConfig(): RuntimeConfig {
  if (cachedConfig) return cachedConfig
  const fallback = defaultConfig()
  try {
    const raw = localStorage.getItem(RUNTIME_CONFIG_KEY)
    if (!raw) {
      cachedConfig = fallback
      return cachedConfig
    }
    const parsed = JSON.parse(raw) as Partial<RuntimeConfig>
    const mode: AppRunMode =
      parsed.mode === 'standalone' || parsed.mode === 'lan' ? parsed.mode : fallback.mode
    cachedConfig = {
      mode,
      serverUrl: typeof parsed.serverUrl === 'string' ? normalizeServerUrl(parsed.serverUrl) : '',
      ai: {
        ...DEFAULT_AI_CONFIG,
        ...(parsed.ai && typeof parsed.ai === 'object' ? parsed.ai : {}),
      },
    }
    return cachedConfig
  } catch {
    cachedConfig = fallback
    return cachedConfig
  }
}

function persistConfig(next: RuntimeConfig): RuntimeConfig {
  cachedConfig = next
  try {
    localStorage.setItem(RUNTIME_CONFIG_KEY, JSON.stringify(next))
  } catch {
    // ignore storage errors
  }
  listeners.forEach((fn) => {
    try {
      fn(next)
    } catch {
      // ignore listener errors
    }
  })
  return next
}

export function saveRuntimeConfig(patch: Partial<RuntimeConfig>): RuntimeConfig {
  const cur = getRuntimeConfig()
  return persistConfig({
    mode: patch.mode ?? cur.mode,
    serverUrl: patch.serverUrl !== undefined ? normalizeServerUrl(patch.serverUrl) : cur.serverUrl,
    ai: patch.ai ? { ...cur.ai, ...patch.ai } : cur.ai,
  })
}

export function updateStandaloneAiConfig(patch: Partial<StandaloneAiConfig>): RuntimeConfig {
  const cur = getRuntimeConfig()
  return persistConfig({
    ...cur,
    ai: { ...cur.ai, ...patch },
  })
}

export function isStandaloneMode(): boolean {
  return getRuntimeConfig().mode === 'standalone'
}

export function buildApiUrl(path: string): string {
  const base = normalizeServerUrl(getRuntimeConfig().serverUrl)
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  return `${base}${normalizedPath}`
}

export function subscribeRuntimeConfig(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
