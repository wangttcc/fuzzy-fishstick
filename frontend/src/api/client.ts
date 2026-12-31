import type {
  ActiveSessionSummary,
  AgentStreamEvent,
  AiConnectionTestResult,
  AiUsageSummary,
  AnswerResponse,
  ChatMessage,
  DeckSummary,
  DeepSeekBalanceResult,
  DeepSeekConfig,
  EvaluationResult,
  ImportCommitItem,
  ImportCommitResponse,
  ImportJobState,
  ImportPreviewResponse,
  KnowledgeItemDto,
  LearningModuleMeta,
  MistakeItem,
  SessionNextResponse,
  SettingsResponse,
  StatsOverview,
  StudyPlanConfig,
  StudyScheduleTask,
} from '../types'
import { buildApiUrl, isStandaloneMode, normalizeServerUrl } from './runtimeConfig'
import { localBackend } from '../local/localBackend'
import { runLocalAgentChat } from '../local/localAgent'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(buildApiUrl(path), {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  })
  if (!res.ok) {
    let message = `请求失败 (${res.status})`
    try {
      const data = await res.json()
      if (data?.error) message = data.error
    } catch {
      // ignore
    }
    throw new Error(message)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export interface HealthResponse {
  status: string
  sqlite: string
  decks: number
  items: number
  lanAddresses?: string[]
}

export async function testLanServer(url: string): Promise<{
  ok: boolean
  decks?: number
  items?: number
  lanAddresses?: string[]
  message: string
}> {
  const normalized = normalizeServerUrl(url)
  const target = normalized ? `${normalized}/api/health` : '/api/health'
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 6000)
  try {
    const res = await fetch(target, { signal: controller.signal })
    if (!res.ok) return { ok: false, message: `连接失败 (HTTP ${res.status})` }
    const data = (await res.json()) as HealthResponse
    return {
      ok: true,
      decks: data.decks,
      items: data.items,
      lanAddresses: data.lanAddresses ?? [],
      message: `连接成功！已检测到 ${data.decks} 个卡组、${data.items} 条知识点`,
    }
  } catch (e: any) {
    return {
      ok: false,
      message:
        e?.name === 'AbortError'
          ? '连接超时，请确认电脑端已开启 ENABLE_LAN_ACCESS=true 且在同一局域网'
          : e?.message ?? '无法连接到电脑端服务',
    }
  } finally {
    window.clearTimeout(timer)
  }
}

export async function triggerBackupDownload(format: 'json' | 'markdown'): Promise<void> {
  if (isStandaloneMode()) {
    const out = await localBackend.exportBackup(format)
    const blob = new Blob([out.content], { type: out.mimeType })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = out.filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    return
  }
  const url = buildApiUrl(`/api/export/backup?format=${format}`)
  const a = document.createElement('a')
  a.href = url
  a.download = ''
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export const api = {
  health: (): Promise<HealthResponse> =>
    isStandaloneMode() ? localBackend.health() : request<HealthResponse>('/api/health'),

  getModules: (): Promise<LearningModuleMeta[]> =>
    isStandaloneMode() ? localBackend.getModules() : request<LearningModuleMeta[]>('/api/modules'),

  getSettings: (): Promise<SettingsResponse> =>
    isStandaloneMode() ? localBackend.getSettings() : request<SettingsResponse>('/api/settings'),

  updateSettings: (body: Partial<SettingsResponse['preferences']>) =>
    isStandaloneMode()
      ? localBackend.updateSettings(body)
      : request<SettingsResponse['preferences']>('/api/settings', { method: 'PUT', body: JSON.stringify(body) }),

  updateDeepSeekSettings: (body: {
    apiKey?: string
    clearApiKey?: boolean
    baseUrl?: string
    chatModel?: string
    reasonerModel?: string
  }): Promise<DeepSeekConfig> =>
    isStandaloneMode()
      ? localBackend.updateDeepSeekSettings(body)
      : request<DeepSeekConfig>('/api/settings/deepseek', { method: 'PUT', body: JSON.stringify(body) }),

  testAi: (): Promise<AiConnectionTestResult> =>
    isStandaloneMode() ? localBackend.testAi() : request<AiConnectionTestResult>('/api/settings/test-ai', { method: 'POST' }),

  getDeepSeekBalance: (): Promise<DeepSeekBalanceResult> =>
    isStandaloneMode()
      ? localBackend.getDeepSeekBalance()
      : request<DeepSeekBalanceResult>('/api/settings/deepseek/balance'),

  getDeepSeekUsage: (): Promise<AiUsageSummary> =>
    isStandaloneMode()
      ? localBackend.getDeepSeekUsage()
      : request<AiUsageSummary>('/api/settings/deepseek/usage'),

  clearDeepSeekUsage: (): Promise<void> =>
    isStandaloneMode()
      ? localBackend.clearDeepSeekUsage()
      : request<void>('/api/settings/deepseek/usage', { method: 'DELETE' }),

  getDecks: (): Promise<DeckSummary[]> =>
    isStandaloneMode() ? localBackend.getDecks() : request<DeckSummary[]>('/api/decks'),

  createDeck: (body: { name: string; description: string; moduleType: string; dailyNewLimit: number; targetRetention: number }) =>
    isStandaloneMode()
      ? localBackend.createDeck(body)
      : request<DeckSummary>('/api/decks', { method: 'POST', body: JSON.stringify(body) }),

  updateDeck: (
    id: string,
    body: { name?: string; description?: string; dailyNewLimit?: number; targetRetention?: number }
  ): Promise<DeckSummary> =>
    isStandaloneMode()
      ? localBackend.updateDeck(id, body)
      : request<DeckSummary>(`/api/decks/${id}`, { method: 'PUT', body: JSON.stringify(body) }),

  deleteDeck: (id: string): Promise<void> =>
    isStandaloneMode() ? localBackend.deleteDeck(id) : request<void>(`/api/decks/${id}`, { method: 'DELETE' }),

  getStudyPlan: (): Promise<StudyPlanConfig> =>
    isStandaloneMode() ? localBackend.getStudyPlan() : request<StudyPlanConfig>('/api/plan'),

  saveStudyPlan: (plan: StudyPlanConfig): Promise<StudyPlanConfig> =>
    isStandaloneMode()
      ? localBackend.saveStudyPlan(plan)
      : request<StudyPlanConfig>('/api/plan', { method: 'PUT', body: JSON.stringify(plan) }),

  toggleStudyPlanTask: (body: { date: string; taskId: string; completed: boolean }): Promise<StudyPlanConfig> =>
    isStandaloneMode()
      ? localBackend.toggleStudyPlanTask(body)
      : request<StudyPlanConfig>('/api/plan/toggle-task', { method: 'POST', body: JSON.stringify(body) }),

  addStudyPlanDateTask: (body: { date: string; task: Partial<StudyScheduleTask> }): Promise<StudyPlanConfig> =>
    isStandaloneMode()
      ? localBackend.addStudyPlanDateTask(body)
      : request<StudyPlanConfig>('/api/plan/date-tasks', { method: 'POST', body: JSON.stringify(body) }),

  removeStudyPlanDateTask: (date: string, taskId: string): Promise<StudyPlanConfig> =>
    isStandaloneMode()
      ? localBackend.removeStudyPlanDateTask(date, taskId)
      : request<StudyPlanConfig>(
          `/api/plan/date-tasks/${encodeURIComponent(date)}/${encodeURIComponent(taskId)}`,
          { method: 'DELETE' }
        ),

  carryOverStudyPlanTasks: (body: {
    fromDate: string
    toDate: string
  }): Promise<{ plan: StudyPlanConfig; addedCount: number }> =>
    isStandaloneMode()
      ? localBackend.carryOverStudyPlanTasks(body)
      : request<{ plan: StudyPlanConfig; addedCount: number }>('/api/plan/carry-over', {
          method: 'POST',
          body: JSON.stringify(body),
        }),

  getItems: (params?: { deckId?: string; keyword?: string; tag?: string; pageSize?: number }) => {
    if (isStandaloneMode()) return localBackend.getItems(params)
    const sp = new URLSearchParams()
    if (params?.deckId) sp.set('deckId', params.deckId)
    if (params?.keyword) sp.set('keyword', params.keyword)
    if (params?.tag) sp.set('tag', params.tag)
    if (params?.pageSize) sp.set('pageSize', String(params.pageSize))
    const qs = sp.toString()
    return request<{ total: number; items: KnowledgeItemDto[] }>(`/api/items${qs ? `?${qs}` : ''}`)
  },

  createItem: (body: {
    deckId: string
    title: string
    moduleType?: string
    tags?: string[]
    payload: Record<string, any>
    difficultyHint?: number
  }) =>
    isStandaloneMode()
      ? localBackend.createItem(body)
      : request<KnowledgeItemDto>('/api/items', { method: 'POST', body: JSON.stringify(body) }),

  updateItem: (
    id: string,
    body: {
      title?: string
      tags?: string[]
      payload?: Record<string, any>
      difficultyHint?: number
      sourceRef?: string
    }
  ) =>
    isStandaloneMode()
      ? localBackend.updateItem(id, body)
      : request<KnowledgeItemDto>(`/api/items/${id}`, { method: 'PUT', body: JSON.stringify(body) }),

  optimizeItemMemory: (id: string): Promise<KnowledgeItemDto> =>
    isStandaloneMode()
      ? localBackend.optimizeItemMemory(id)
      : request<KnowledgeItemDto>(`/api/items/${id}/optimize-memory`, { method: 'POST' }),

  quickReviewItem: (id: string, finalRating: number, durationMs = 0) =>
    isStandaloneMode()
      ? localBackend.quickReviewItem(id, finalRating, durationMs)
      : request<{ memoryState: KnowledgeItemDto['memoryState']; nextIntervalText: string }>(
          `/api/items/${id}/quick-review`,
          { method: 'POST', body: JSON.stringify({ finalRating, durationMs }) }
        ),

  deleteItem: (id: string): Promise<void> =>
    isStandaloneMode() ? localBackend.deleteItem(id) : request<void>(`/api/items/${id}`, { method: 'DELETE' }),

  previewImport: (body: {
    deckId?: string | null
    format: string
    content: string
    useAiSplit: boolean
    autoDetectModule?: boolean
    fileName?: string | null
  }) =>
    request<ImportPreviewResponse>('/api/import/preview', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  uploadImportPreview: async (formData: FormData): Promise<ImportPreviewResponse> => {
    const res = await fetch(buildApiUrl('/api/import/upload-preview'), {
      method: 'POST',
      body: formData,
    })
    if (!res.ok) {
      let message = `上传解析失败 (${res.status})`
      try {
        const data = await res.json()
        if (data?.error) message = data.error
      } catch {
        // ignore
      }
      throw new Error(message)
    }
    return (await res.json()) as ImportPreviewResponse
  },

  startUploadImportJob: async (formData: FormData): Promise<ImportJobState> => {
    if (isStandaloneMode()) return localBackend.startUploadImportJob(formData)
    const res = await fetch(buildApiUrl('/api/import/jobs/upload'), { method: 'POST', body: formData })
    if (!res.ok) {
      let message = `启动后台解析失败 (${res.status})`
      try {
        const data = await res.json()
        if (data?.error) message = data.error
      } catch {
        // ignore
      }
      throw new Error(message)
    }
    return (await res.json()) as ImportJobState
  },

  startTextImportJob: (body: {
    deckId?: string | null
    format: string
    content: string
    useAiSplit: boolean
    autoDetectModule: boolean
    fileName?: string | null
    provider?: string | null
    model?: string | null
  }) =>
    isStandaloneMode()
      ? localBackend.startTextImportJob(body)
      : request<ImportJobState>('/api/import/jobs/text', {
          method: 'POST',
          body: JSON.stringify(body),
        }),

  getImportJob: (jobId: string) =>
    isStandaloneMode() ? localBackend.getImportJob(jobId) : request<ImportJobState>(`/api/import/jobs/${jobId}`),

  cancelImportJob: (jobId: string) =>
    isStandaloneMode()
      ? localBackend.cancelImportJob(jobId)
      : request<{ cancelled: boolean }>(`/api/import/jobs/${jobId}/cancel`, { method: 'POST' }),

  commitImport: (body: {
    defaultDeckId?: string | null
    autoCreateDecks: boolean
    items: ImportCommitItem[]
  }) =>
    isStandaloneMode()
      ? localBackend.commitImport(body)
      : request<ImportCommitResponse>('/api/import/commit', {
          method: 'POST',
          body: JSON.stringify(body),
        }),

  getActiveSession: (): Promise<{ session: ActiveSessionSummary | null }> =>
    isStandaloneMode()
      ? localBackend.getActiveSession()
      : request<{ session: ActiveSessionSummary | null }>('/api/sessions/active'),

  abandonSession: (sessionId: string): Promise<{ abandoned: boolean }> =>
    isStandaloneMode()
      ? localBackend.abandonSession(sessionId)
      : request<{ abandoned: boolean }>(`/api/sessions/${sessionId}/abandon`, { method: 'POST' }),

  createSession: (body: {
    mode?: string
    deckId?: string
    tags?: string[]
    limit?: number
    updateFsrs?: boolean
    itemIds?: string[]
    mistakesOnly?: boolean
  }) =>
    isStandaloneMode()
      ? localBackend.createSession(body)
      : request<{ id: string; mode: string; totalCount: number; completedCount: number }>('/api/sessions', {
          method: 'POST',
          body: JSON.stringify(body),
        }),

  getNextQuestion: (sessionId: string, quizType?: string) =>
    isStandaloneMode()
      ? localBackend.getNextQuestion(sessionId, quizType)
      : request<SessionNextResponse>(
          `/api/sessions/${sessionId}/next${quizType ? `?quizType=${encodeURIComponent(quizType)}` : ''}`
        ),

  requestHint: (sessionId: string, itemId: string, level: number) =>
    isStandaloneMode()
      ? localBackend.requestHint(sessionId, itemId, level)
      : request<{ level: number; hint: string; hintUsedCount: number }>(`/api/sessions/${sessionId}/hint`, {
          method: 'POST',
          body: JSON.stringify({ itemId, level }),
        }),

  submitAnswer: (sessionId: string, body: { itemId: string; quizType?: string; answer: string; hintUsedCount: number; durationMs: number }) =>
    isStandaloneMode()
      ? localBackend.submitAnswer(sessionId, body)
      : request<AnswerResponse>(`/api/sessions/${sessionId}/answer`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),

  revealAnswer: (sessionId: string, itemId: string) =>
    isStandaloneMode()
      ? localBackend.revealAnswer(sessionId, itemId)
      : request<{ referencePayload: Record<string, any> }>(`/api/sessions/${sessionId}/reveal`, {
          method: 'POST',
          body: JSON.stringify({ itemId }),
        }),

  confirmRating: (
    sessionId: string,
    body: {
      itemId: string
      quizType?: string
      promptSnapshot: string
      userAnswer: string
      hintUsedCount: number
      evaluation?: EvaluationResult | null
      followupHistory?: ChatMessage[]
      finalRating: number
      durationMs: number
      requeueOnAgain?: boolean
    }
  ) =>
    isStandaloneMode()
      ? localBackend.confirmRating(sessionId, body)
      : request<{
          completedCount: number
          totalCount: number
          sessionFinished: boolean
          requeued?: boolean
          nextState: { state: string; nextIntervalText: string }
        }>(`/api/sessions/${sessionId}/confirm-rating`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),

  getOverview: (): Promise<StatsOverview> =>
    isStandaloneMode() ? localBackend.getOverview() : request<StatsOverview>('/api/stats/overview'),

  getMistakes: (tag?: string): Promise<MistakeItem[]> =>
    isStandaloneMode()
      ? localBackend.getMistakes(tag)
      : request<MistakeItem[]>(
          tag ? `/api/stats/mistakes?tag=${encodeURIComponent(tag)}` : '/api/stats/mistakes'
        ),
}

export async function streamFollowup(
  sessionId: string,
  body: {
    itemId: string
    userAnswer: string
    evaluation: EvaluationResult
    history: ChatMessage[]
    message: string
    useReasoner: boolean
  },
  onDelta: (delta: string) => void,
  signal?: AbortSignal
): Promise<void> {
  if (isStandaloneMode()) {
    return localBackend.streamFollowup(sessionId, body, onDelta, signal)
  }

  const res = await fetch(buildApiUrl(`/api/sessions/${sessionId}/followup`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok || !res.body) {
    throw new Error(`追问请求失败 (${res.status})`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return
      try {
        const parsed = JSON.parse(data)
        if (parsed?.delta) onDelta(parsed.delta)
      } catch {
        // ignore malformed chunk
      }
    }
  }
}

export async function streamAgentChat(
  body: { history: ChatMessage[]; message: string },
  onEvent: (ev: AgentStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  if (isStandaloneMode()) {
    return runLocalAgentChat(body, onEvent, signal)
  }

  const res = await fetch(buildApiUrl('/api/agent/chat'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok || !res.body) {
    throw new Error(`助教请求失败 (${res.status})`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return
      try {
        const parsed = JSON.parse(data) as AgentStreamEvent
        if (parsed?.type) onEvent(parsed)
      } catch {
        // ignore malformed chunk
      }
    }
  }
}
