export interface LearningModuleMeta {
  moduleType: string
  displayName: string
  description: string
  defaultQuizType: string
  supportedQuizTypes: string[]
  payloadSchema: Record<string, unknown>
}

export interface DeckSummary {
  id: string
  name: string
  description: string
  moduleType: string
  dailyNewLimit: number
  targetRetention: number
  totalCount: number
  newCount: number
  dueCount: number
  learningCount: number
  createdAt: string
  updatedAt: string
}

export interface MemoryStateDto {
  state: 'New' | 'Learning' | 'Review' | 'Relearning'
  stability: number
  difficulty: number
  elapsedDays: number
  scheduledDays: number
  reps: number
  lapses: number
  lastReviewAt?: string | null
  dueAt: string
}

export interface KnowledgeItemDto {
  id: string
  deckId: string
  moduleType: string
  title: string
  tags: string[]
  payload: Record<string, any>
  difficultyHint: number
  sourceRef?: string | null
  createdAt: string
  updatedAt: string
  memoryState?: MemoryStateDto | null
}

export interface EvaluationResult {
  score: number
  verdict: 'correct' | 'partial' | 'incorrect'
  matchedPoints: string[]
  missedPoints: string[]
  feedback: string
  mnemonic?: string | null
  suggestedRating: number
  usedLlm: boolean
  isSelfEvalFallback: boolean
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system'
  content: string
}

export interface SessionNextResponse {
  done: boolean
  sessionId: string
  mode: string
  index?: number
  totalCount: number
  completedCount: number
  item?: {
    id: string
    deckId: string
    deckName: string
    moduleType: string
    moduleDisplayName: string
    title: string
    tags: string[]
    supportedQuizTypes: string[]
    activeQuizType: string
    state: string
    reps: number
    lapses: number
  }
  quiz?: Record<string, any>
  intervalPreviews?: Record<string, string>
}

export interface AnswerResponse {
  evaluation: EvaluationResult
  hintUsedCount: number
  referencePayload: Record<string, any>
}

export interface HeatmapPoint {
  date: string
  count: number
}

export interface StatsOverview {
  dueToday: number
  newTotal: number
  relearningCount: number
  totalItems: number
  completedToday: number
  streakDays: number
  heatmap: HeatmapPoint[]
  weakTags: { tag: string; count: number }[]
}

export interface MistakeItem {
  itemId: string
  deckId: string
  deckName: string
  moduleType: string
  title: string
  tags: string[]
  state: string
  lapses: number
  reps: number
  consecutiveCorrect: number
  requiredConsecutiveCorrect: number
  lastRating?: number | null
  lastScore?: number | null
  lastReviewedAt?: string | null
  payload?: Record<string, any>
  lastUserAnswer?: string | null
  lastMissedPoints?: string[]
}

export interface DeepSeekConfig {
  configured: boolean
  hasCustomKey: boolean
  baseUrl: string
  chatModel: string
  reasonerModel: string
}

export interface DeepSeekBalanceResult {
  ok: boolean
  isAvailable: boolean
  currency: string
  totalBalance: string
  grantedBalance: string
  toppedUpBalance: string
  message: string
  checkedAt: string
}

export interface AiUsageRecord {
  id: string
  timestamp: string
  scene: string
  model: string
  promptTokens: number
  cacheHitTokens: number
  completionTokens: number
  totalTokens: number
  estimatedCostCny: number
  success: boolean
  note?: string | null
}

export interface AiUsageSummary {
  totalCalls: number
  totalPromptTokens: number
  totalCacheHitTokens: number
  totalCompletionTokens: number
  totalTokens: number
  estimatedTotalCostCny: number
  recentLogs: AiUsageRecord[]
}

export interface SettingsResponse {
  preferences: {
    dailyNewLimit: number
    targetRetention: number
    useReasonerForFollowup: boolean
    enableTts: boolean
  }
  ai: DeepSeekConfig
}

export interface AiConnectionTestResult {
  connected: boolean
  latencyMs: number
  model: string
  message: string
}

export interface ImportPreviewCard {
  title: string
  moduleType: string
  suggestedDeckId?: string | null
  suggestedDeckName?: string | null
  tags: string[]
  payload: Record<string, any>
  difficultyHint: number
}

export interface ImportPreviewResponse {
  fileName?: string | null
  format: string
  usedAi: boolean
  autoDetectModule: boolean
  chunkCount: number
  warning?: string | null
  items: ImportPreviewCard[]
}

export interface ImportCommitItem {
  title: string
  moduleType?: string
  deckId?: string | null
  suggestedDeckName?: string | null
  tags?: string[]
  payload: Record<string, any>
  difficultyHint: number
}

export interface ImportCommitResponse {
  imported: number
  failed: number
  createdDecks: { id: string; name: string; moduleType: string }[]
  errors: string[]
}

export interface ImportJobState {
  jobId: string
  fileName?: string | null
  format: string
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  autoDetectModule: boolean
  useAiSplit: boolean
  usedAi: boolean
  usedProvider?: string | null
  usedModel?: string | null
  totalChunks: number
  completedChunks: number
  itemCount: number
  elapsedMs: number
  warning?: string | null
  error?: string | null
  createdAt: string
  finishedAt?: string | null
  items?: ImportPreviewCard[]
}

export interface AgentClientAction {
  type: string
  label: string
  targetPath: string
  summary?: string | null
}

export interface AgentToolStep {
  toolName: string
  toolLabel: string
  argumentsJson: string
  resultJson?: string
}

export interface AgentStreamEvent {
  type: 'delta' | 'tool_call' | 'tool_result' | 'action' | 'error' | 'done'
  text?: string | null
  toolName?: string | null
  toolLabel?: string | null
  argumentsJson?: string | null
  resultJson?: string | null
  action?: AgentClientAction | null
  error?: string | null
}

export type StudyPlanMode = 'Daily' | 'Review' | 'Cram' | 'Interview' | 'Feynman' | 'Mistakes'

export interface StudyScheduleTask {
  id: string
  title: string
  timeSlot: string
  durationMinutes: number
  deckId?: string | null
  mode: StudyPlanMode
  targetCount: number
  note: string
}

export interface StudyScheduleDay {
  dayOfWeek: number // 1=Mon .. 7=Sun
  isRestDay: boolean
  dailyTargetCount?: number | null
  tasks: StudyScheduleTask[]
}

export interface StudyReminderSettings {
  enabled: boolean
  dailySummaryTime: string
  advanceMinutes: number
  enableSound: boolean
  enableDesktopNotification: boolean
}

export interface StudyDatePlan {
  date: string
  note: string
  tasks: StudyScheduleTask[]
}

export interface StudyPlanConfig {
  enabled: boolean
  planName: string
  goalTitle: string
  targetDate?: string | null
  dailyTargetCount: number
  dailyMinutesTarget: number
  weeklySchedule: StudyScheduleDay[]
  completedTaskKeys: string[]
  reminder: StudyReminderSettings
  datePlans: StudyDatePlan[]
  updatedAt: string
}

export interface ActiveSessionSummary {
  id: string
  mode: string
  deckId?: string | null
  deckName?: string | null
  totalCount: number
  completedCount: number
  startedAt: string
}
