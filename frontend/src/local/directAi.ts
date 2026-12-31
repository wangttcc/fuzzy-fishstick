import type {
  AiConnectionTestResult,
  AiUsageRecord,
  AiUsageSummary,
  ChatMessage,
  DeepSeekBalanceResult,
} from '../types'
import { getRuntimeConfig } from '../api/runtimeConfig'

const USAGE_STORAGE_KEY = 'dteacher_ai_usage_logs'
const MAX_USAGE_LOGS = 100

export function stripCodeFences(raw: string): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed.startsWith('```')) return trimmed
  const withoutStart = trimmed.replace(/^```(?:json)?\s*/i, '')
  return withoutStart.replace(/\s*```$/, '').trim()
}

function normalizeEndpoint(baseUrl: string): string {
  const clean = (baseUrl ?? '').trim().replace(/\/+$/, '')
  if (!clean) return ''
  return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`
}

function buildBalanceUrl(baseUrl: string): string {
  let clean = (baseUrl ?? 'https://api.deepseek.com').trim().replace(/\/+$/, '')
  if (clean.toLowerCase().endsWith('/chat/completions')) {
    clean = clean.slice(0, -'/chat/completions'.length).replace(/\/+$/, '')
  }
  if (clean.toLowerCase().endsWith('/v1')) {
    clean = clean.slice(0, -'/v1'.length).replace(/\/+$/, '')
  }
  return `${clean}/user/balance`
}

function estimateCostCny(promptTokens: number, cacheHitTokens: number, completionTokens: number): number {
  const cacheMiss = Math.max(0, promptTokens - cacheHitTokens)
  return (cacheMiss * 2.0 + cacheHitTokens * 0.2 + completionTokens * 3.0) / 1_000_000.0
}

function emptyUsageSummary(): AiUsageSummary {
  return {
    totalCalls: 0,
    totalPromptTokens: 0,
    totalCacheHitTokens: 0,
    totalCompletionTokens: 0,
    totalTokens: 0,
    estimatedTotalCostCny: 0,
    recentLogs: [],
  }
}

export function getLocalUsageSummary(): AiUsageSummary {
  try {
    const raw = localStorage.getItem(USAGE_STORAGE_KEY)
    if (!raw) return emptyUsageSummary()
    const parsed = JSON.parse(raw) as Partial<AiUsageSummary>
    return {
      totalCalls: parsed.totalCalls ?? 0,
      totalPromptTokens: parsed.totalPromptTokens ?? 0,
      totalCacheHitTokens: parsed.totalCacheHitTokens ?? 0,
      totalCompletionTokens: parsed.totalCompletionTokens ?? 0,
      totalTokens: parsed.totalTokens ?? 0,
      estimatedTotalCostCny: parsed.estimatedTotalCostCny ?? 0,
      recentLogs: Array.isArray(parsed.recentLogs) ? parsed.recentLogs : [],
    }
  } catch {
    return emptyUsageSummary()
  }
}

export function clearLocalUsageLogs(): void {
  try {
    localStorage.removeItem(USAGE_STORAGE_KEY)
  } catch {
    // ignore
  }
}

function recordLocalUsage(entry: {
  scene: string
  model: string
  promptTokens: number
  cacheHitTokens: number
  completionTokens: number
  totalTokens: number
  success: boolean
  note?: string | null
}): void {
  try {
    const cur = getLocalUsageSummary()
    const computedTotal = entry.totalTokens > 0 ? entry.totalTokens : entry.promptTokens + entry.completionTokens
    const estCost = estimateCostCny(entry.promptTokens, entry.cacheHitTokens, entry.completionTokens)
    const rec: AiUsageRecord = {
      id: Math.random().toString(36).slice(2, 14),
      timestamp: new Date().toISOString(),
      scene: entry.scene,
      model: entry.model,
      promptTokens: entry.promptTokens,
      cacheHitTokens: entry.cacheHitTokens,
      completionTokens: entry.completionTokens,
      totalTokens: computedTotal,
      estimatedCostCny: Math.round(estCost * 1_000_000) / 1_000_000,
      success: entry.success,
      note: entry.note ?? null,
    }
    const next: AiUsageSummary = {
      totalCalls: cur.totalCalls + 1,
      totalPromptTokens: cur.totalPromptTokens + entry.promptTokens,
      totalCacheHitTokens: cur.totalCacheHitTokens + entry.cacheHitTokens,
      totalCompletionTokens: cur.totalCompletionTokens + entry.completionTokens,
      totalTokens: cur.totalTokens + computedTotal,
      estimatedTotalCostCny: Math.round((cur.estimatedTotalCostCny + estCost) * 1_000_000) / 1_000_000,
      recentLogs: [rec, ...cur.recentLogs].slice(0, MAX_USAGE_LOGS),
    }
    localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore storage errors
  }
}

function resolveDeepSeekConfig(opts?: { model?: string; useReasoner?: boolean }) {
  const ai = getRuntimeConfig().ai
  const apiKey = ai.deepseekApiKey.trim()
  if (!apiKey) return null

  const defaultModel = opts?.useReasoner
    ? ai.deepseekReasonerModel.trim() || 'deepseek-reasoner'
    : ai.deepseekChatModel.trim() || 'deepseek-chat'

  return {
    apiKey,
    baseUrl: ai.deepseekBaseUrl.trim() || 'https://api.deepseek.com',
    model: opts?.model?.trim() || defaultModel,
  }
}

export function isAnyAiConfigured(): boolean {
  return Boolean(getRuntimeConfig().ai.deepseekApiKey.trim())
}

export function isDeepSeekConfigured(): boolean {
  return Boolean(getRuntimeConfig().ai.deepseekApiKey.trim())
}

export async function completeJson(
  messages: ChatMessage[],
  opts?: {
    model?: string
    useReasoner?: boolean
    timeoutMs?: number
    scene?: string
    signal?: AbortSignal
  }
): Promise<{
  success: boolean
  rawJson?: string
  errorMessage?: string
  usedProvider?: string
  usedModel?: string
}> {
  const cfg = resolveDeepSeekConfig(opts)
  if (!cfg) {
    return { success: false, errorMessage: '未配置 DeepSeek API Key' }
  }

  const scene = opts?.scene ?? 'AI 调用'
  const endpoint = normalizeEndpoint(cfg.baseUrl)
  const controller = new AbortController()
  const externalSignal = opts?.signal
  const onExternalAbort = () => controller.abort()
  if (externalSignal) {
    if (externalSignal.aborted) {
      return { success: false, usedProvider: 'deepseek', usedModel: cfg.model, errorMessage: '请求已取消' }
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true })
  }
  const timeout = window.setTimeout(() => controller.abort(), opts?.timeoutMs ?? 45_000)

  const isReasoner = cfg.model.toLowerCase().includes('reasoner')
  const reqBody: Record<string, any> = {
    model: cfg.model,
    messages,
    response_format: { type: 'json_object' },
  }
  if (!isReasoner) {
    reqBody.temperature = 0.2
  }

  try {
    let res: Response | null = null
    for (let attempt = 0; attempt < 2; attempt++) {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify(reqBody),
        signal: controller.signal,
      })
      if (res.ok || (res.status !== 429 && res.status < 500) || attempt === 1) break
      await new Promise((r) => window.setTimeout(r, 700))
    }

    if (!res || !res.ok) {
      const msg = `模型请求失败 (${res?.status ?? 'ERR'})`
      recordLocalUsage({
        scene,
        model: cfg.model,
        promptTokens: 0,
        cacheHitTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        success: false,
        note: msg,
      })
      return {
        success: false,
        usedProvider: 'deepseek',
        usedModel: cfg.model,
        errorMessage: msg,
      }
    }

    const data = await res.json()
    const usage = data?.usage ?? {}
    recordLocalUsage({
      scene,
      model: cfg.model,
      promptTokens: Number(usage.prompt_tokens) || 0,
      cacheHitTokens: Number(usage.prompt_cache_hit_tokens) || 0,
      completionTokens: Number(usage.completion_tokens) || 0,
      totalTokens: Number(usage.total_tokens) || 0,
      success: true,
    })

    const content = data?.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim()) {
      return {
        success: false,
        usedProvider: 'deepseek',
        usedModel: cfg.model,
        errorMessage: '模型返回内容为空',
      }
    }

    return {
      success: true,
      rawJson: stripCodeFences(content),
      usedProvider: 'deepseek',
      usedModel: cfg.model,
    }
  } catch (e: any) {
    const msg = e?.name === 'AbortError' ? '模型请求超时' : e?.message ?? '网络异常'
    recordLocalUsage({
      scene,
      model: cfg.model,
      promptTokens: 0,
      cacheHitTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      success: false,
      note: msg,
    })
    return {
      success: false,
      usedProvider: 'deepseek',
      usedModel: cfg.model,
      errorMessage: msg,
    }
  } finally {
    window.clearTimeout(timeout)
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort)
    }
  }
}

export async function streamChat(
  messages: ChatMessage[],
  opts: { useReasoner?: boolean; scene?: string },
  onDelta: (delta: string) => void,
  signal?: AbortSignal
): Promise<void> {
  const ai = getRuntimeConfig().ai
  const apiKey = ai.deepseekApiKey.trim()
  if (!apiKey) {
    throw new Error('手机独立模式下请先在「外观与设置」中填写 DeepSeek API Key 才能使用连环追问。')
  }

  const baseUrl = ai.deepseekBaseUrl.trim() || 'https://api.deepseek.com'
  const model = opts.useReasoner
    ? ai.deepseekReasonerModel.trim() || 'deepseek-reasoner'
    : ai.deepseekChatModel.trim() || 'deepseek-chat'
  const scene = opts.scene ?? '连环追问'

  const res = await fetch(normalizeEndpoint(baseUrl), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      stream_options: { include_usage: true },
      temperature: opts.useReasoner ? undefined : 0.4,
    }),
    signal,
  })

  if (!res.ok || !res.body) {
    const msg = `追问请求失败 (${res.status})`
    recordLocalUsage({
      scene,
      model,
      promptTokens: 0,
      cacheHitTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      success: false,
      note: msg,
    })
    throw new Error(msg)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let promptTokens = 0
  let cacheHitTokens = 0
  let completionTokens = 0
  let totalTokens = 0
  let completed = false

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''

      for (const rawLine of lines) {
        const line = rawLine.trim()
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (payload === '[DONE]') {
          completed = true
          return
        }
        try {
          const parsed = JSON.parse(payload)
          if (parsed?.usage) {
            promptTokens = Number(parsed.usage.prompt_tokens) || 0
            cacheHitTokens = Number(parsed.usage.prompt_cache_hit_tokens) || 0
            completionTokens = Number(parsed.usage.completion_tokens) || 0
            totalTokens = Number(parsed.usage.total_tokens) || 0
          }
          const delta = parsed?.choices?.[0]?.delta?.content
          if (typeof delta === 'string' && delta.length > 0) {
            onDelta(delta)
          }
        } catch {
          // ignore partial JSON lines
        }
      }
    }
  } finally {
    recordLocalUsage({
      scene,
      model,
      promptTokens,
      cacheHitTokens,
      completionTokens,
      totalTokens,
      success: completed || totalTokens > 0,
      note: completed || totalTokens > 0 ? null : '流式输出中断',
    })
  }
}

export async function testAiConnection(): Promise<AiConnectionTestResult> {
  const ai = getRuntimeConfig().ai
  const apiKey = ai.deepseekApiKey.trim()
  const baseUrl = ai.deepseekBaseUrl.trim() || 'https://api.deepseek.com'
  const model = ai.deepseekChatModel.trim() || 'deepseek-chat'

  if (!apiKey) {
    return {
      connected: false,
      latencyMs: 0,
      model,
      message: '请先填写 DeepSeek API Key',
    }
  }

  const start = performance.now()
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15_000)

  try {
    const res = await fetch(normalizeEndpoint(baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: '回复 OK' }],
        max_tokens: 8,
      }),
      signal: controller.signal,
    })
    const latencyMs = Math.round(performance.now() - start)
    if (!res.ok) {
      recordLocalUsage({
        scene: '连通性测试',
        model,
        promptTokens: 0,
        cacheHitTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        success: false,
        note: `HTTP ${res.status}`,
      })
      return {
        connected: false,
        latencyMs,
        model,
        message: `连接失败 (HTTP ${res.status})`,
      }
    }
    const data = await res.json().catch(() => ({}))
    const usage = data?.usage ?? {}
    recordLocalUsage({
      scene: '连通性测试',
      model,
      promptTokens: Number(usage.prompt_tokens) || 0,
      cacheHitTokens: Number(usage.prompt_cache_hit_tokens) || 0,
      completionTokens: Number(usage.completion_tokens) || 0,
      totalTokens: Number(usage.total_tokens) || 0,
      success: true,
    })
    return {
      connected: true,
      latencyMs,
      model,
      message: `连接成功 (${model}, ${latencyMs} ms)`,
    }
  } catch (e: any) {
    const latencyMs = Math.round(performance.now() - start)
    recordLocalUsage({
      scene: '连通性测试',
      model,
      promptTokens: 0,
      cacheHitTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      success: false,
      note: e?.name === 'AbortError' ? '连接超时' : '网络错误',
    })
    return {
      connected: false,
      latencyMs,
      model,
      message: e?.name === 'AbortError' ? '连接超时' : e?.message ?? '网络错误',
    }
  } finally {
    window.clearTimeout(timeout)
  }
}

export async function fetchDeepSeekBalance(): Promise<DeepSeekBalanceResult> {
  const ai = getRuntimeConfig().ai
  const apiKey = ai.deepseekApiKey.trim()
  const checkedAt = new Date().toISOString()

  if (!apiKey) {
    return {
      ok: false,
      isAvailable: false,
      currency: 'CNY',
      totalBalance: '0.00',
      grantedBalance: '0.00',
      toppedUpBalance: '0.00',
      message: '尚未配置有效的 DeepSeek API Key。',
      checkedAt,
    }
  }

  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15_000)

  try {
    const res = await fetch(buildBalanceUrl(ai.deepseekBaseUrl), {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    })
    if (!res.ok) {
      return {
        ok: false,
        isAvailable: false,
        currency: 'CNY',
        totalBalance: '0.00',
        grantedBalance: '0.00',
        toppedUpBalance: '0.00',
        message: `查询余额失败（HTTP ${res.status}），当前接口地址可能不支持余额查询。`,
        checkedAt,
      }
    }
    const data = await res.json()
    const infos: any[] = Array.isArray(data?.balance_infos) ? data.balance_infos : []
    const chosen = infos.find((x) => String(x?.currency ?? '').toUpperCase() === 'CNY') ?? infos[0] ?? {}
    const isAvailable = Boolean(data?.is_available)
    return {
      ok: true,
      isAvailable,
      currency: String(chosen?.currency ?? 'CNY'),
      totalBalance: String(chosen?.total_balance ?? '0.00'),
      grantedBalance: String(chosen?.granted_balance ?? '0.00'),
      toppedUpBalance: String(chosen?.topped_up_balance ?? '0.00'),
      message: isAvailable ? '账户余额查询成功' : '账户当前余额不足或不可用',
      checkedAt,
    }
  } catch (e: any) {
    return {
      ok: false,
      isAvailable: false,
      currency: 'CNY',
      totalBalance: '0.00',
      grantedBalance: '0.00',
      toppedUpBalance: '0.00',
      message: e?.name === 'AbortError' ? '查询余额超时。' : e?.message ?? '查询余额失败。',
      checkedAt,
    }
  } finally {
    window.clearTimeout(timeout)
  }
}

export interface LocalToolDefinition {
  name: string
  description: string
  parameters: Record<string, any>
}

export interface LocalToolCall {
  id: string
  name: string
  argumentsJson: string
}

export interface LocalToolTurnResult {
  success: boolean
  content: string | null
  toolCalls: LocalToolCall[]
  errorMessage?: string
}

export async function completeWithTools(
  messages: Record<string, any>[],
  tools: LocalToolDefinition[],
  signal?: AbortSignal
): Promise<LocalToolTurnResult> {
  const ai = getRuntimeConfig().ai
  const apiKey = (ai.deepseekApiKey ?? '').trim()
  if (!apiKey) {
    return {
      success: false,
      content: null,
      toolCalls: [],
      errorMessage: '未配置有效的 DeepSeek API Key，请在设置页填写保存。',
    }
  }

  const model = (ai.deepseekChatModel || 'deepseek-chat').trim()
  const payload: Record<string, any> = {
    model,
    temperature: 0.2,
    messages,
  }
  if (tools.length > 0) {
    payload.tools = tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }))
    payload.tool_choice = 'auto'
  }

  const timeoutController = new AbortController()
  const onExternalAbort = () => timeoutController.abort()
  if (signal) {
    if (signal.aborted) {
      return { success: false, content: null, toolCalls: [], errorMessage: '请求已取消。' }
    }
    signal.addEventListener('abort', onExternalAbort, { once: true })
  }
  const timer = window.setTimeout(() => timeoutController.abort(), 60_000)

  try {
    const res = await fetch(normalizeEndpoint(ai.deepseekBaseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: timeoutController.signal,
    })

    const data = await res.json().catch(() => null)
    if (!res.ok) {
      const errMsg = `AI 服务返回 HTTP ${res.status}`
      recordLocalUsage({
        scene: 'Agent 助教',
        model,
        promptTokens: 0,
        cacheHitTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        success: false,
        note: errMsg,
      })
      return { success: false, content: null, toolCalls: [], errorMessage: errMsg }
    }

    const usage = data?.usage ?? {}
    recordLocalUsage({
      scene: 'Agent 助教',
      model,
      promptTokens: Number(usage.prompt_tokens ?? 0),
      cacheHitTokens: Number(usage.prompt_cache_hit_tokens ?? 0),
      completionTokens: Number(usage.completion_tokens ?? 0),
      totalTokens: Number(usage.total_tokens ?? 0),
      success: true,
    })

    const msg = data?.choices?.[0]?.message
    const content = typeof msg?.content === 'string' ? msg.content : null
    const rawCalls: any[] = Array.isArray(msg?.tool_calls) ? msg.tool_calls : []
    const toolCalls: LocalToolCall[] = rawCalls
      .map((tc) => ({
        id: String(tc?.id ?? Math.random().toString(36).slice(2, 12)),
        name: String(tc?.function?.name ?? ''),
        argumentsJson: String(tc?.function?.arguments ?? '{}'),
      }))
      .filter((tc) => tc.name.length > 0)

    return { success: true, content, toolCalls }
  } catch (e: any) {
    if (e?.name === 'AbortError') {
      return { success: false, content: null, toolCalls: [], errorMessage: '请求已取消。' }
    }
    return {
      success: false,
      content: null,
      toolCalls: [],
      errorMessage: e?.message ?? 'Agent 网络请求失败。',
    }
  } finally {
    window.clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onExternalAbort)
  }
}
