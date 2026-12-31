import type {
  ActiveSessionSummary,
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
  ImportPreviewCard,
  KnowledgeItemDto,
  MistakeItem,
  SessionNextResponse,
  SettingsResponse,
  StatsOverview,
  StudyPlanConfig,
  StudyScheduleTask,
} from '../types'
import {
  addDateTaskToPlan,
  carryOverUnfinishedInPlan,
  normalizeStudyPlan,
  removeDateTaskFromPlan,
  toggleTaskInPlan,
} from '../utils/studyPlan'
import { getRuntimeConfig, updateStandaloneAiConfig } from '../api/runtimeConfig'
import { createInitialMemoryState, formatInterval, previewIntervals, reviewMemory } from './fsrs'
import { evaluateMistakeStatus } from './mistakePolicy'
import { splitMarkdownChunks } from './markdownChunker'
import { buildStudyQueue } from './sessionOrchestrator'
import {
  clearLocalUsageLogs,
  completeJson,
  fetchDeepSeekBalance,
  getLocalUsageSummary,
  isAnyAiConfigured,
  streamChat,
  stripCodeFences,
  testAiConnection,
} from './directAi'
import { buildFollowupMessages, evaluateAnswer, generateQuiz, getModuleMeta, buildHint, MODULES_META } from './modules'
import {
  addReviewLog,
  deleteDeckCascade,
  deleteItemCascade,
  getItem,
  getPreferences,
  getSession,
  getStudyPlanRaw,
  listDecks,
  listItems,
  listReviewLogs,
  listSessions,
  putDeck,
  putItem,
  putSession,
  savePreferences,
  saveStudyPlanRaw,
} from './storage'
import type { LocalDeck } from './seedData'

function uid(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function localDateKey(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function toDeckSummary(deck: LocalDeck, items: KnowledgeItemDto[], nowMs: number): DeckSummary {
  const deckItems = items.filter((i) => i.deckId === deck.id)
  let newCount = 0
  let dueCount = 0
  let learningCount = 0
  for (const it of deckItems) {
    const ms = it.memoryState
    if (!ms || ms.state === 'New') {
      newCount++
    } else {
      if (ms.state === 'Learning' || ms.state === 'Relearning') learningCount++
      if (new Date(ms.dueAt).getTime() <= nowMs) dueCount++
    }
  }
  return {
    ...deck,
    totalCount: deckItems.length,
    newCount,
    dueCount,
    learningCount,
  }
}

interface LocalImportJobInternal extends ImportJobState {
  startedAtMs: number
  cancelled: boolean
  abortController: AbortController
  seenTitles: Set<string>
  items: ImportPreviewCard[]
}

const importJobs = new Map<string, LocalImportJobInternal>()
const ALLOWED_IMPORT_EXTS = new Set(['.md', '.markdown', '.txt', '.csv', '.json'])
const MAX_IMPORT_BYTES = 2 * 1024 * 1024

function parseCsvLine(line: string): string[] {
  const fields: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
        current += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (c === ',' && !inQuotes) {
      fields.push(current.trim())
      current = ''
    } else {
      current += c
    }
  }
  fields.push(current.trim())
  return fields
}

function parseLocalJsonFallback(content: string, fallbackMod: string, targetDeck: LocalDeck | null): ImportPreviewCard[] {
  try {
    const parsed = JSON.parse(content)
    const arr = Array.isArray(parsed) ? parsed : [parsed]
    const out: ImportPreviewCard[] = []
    for (const el of arr) {
      if (!el || typeof el !== 'object') continue
      const payload = el.payload && typeof el.payload === 'object' ? el.payload : el
      const title =
        (typeof el.title === 'string' && el.title.trim()) ||
        (typeof payload.question === 'string' && payload.question.trim()) ||
        (typeof payload.word === 'string' && payload.word.trim()) ||
        (typeof payload.name === 'string' && payload.name.trim()) ||
        (typeof payload.prompt === 'string' && payload.prompt.trim()) ||
        '未命名知识点'
      out.push({
        title,
        moduleType: typeof el.moduleType === 'string' && el.moduleType ? el.moduleType : fallbackMod,
        suggestedDeckId: targetDeck?.id ?? null,
        suggestedDeckName: targetDeck?.name ?? '本地导入卡组',
        tags: Array.isArray(el.tags) ? el.tags.map((t: any) => String(t)).filter(Boolean) : [],
        difficultyHint: Number(el.difficultyHint) || 3,
        payload,
      })
    }
    return out
  } catch {
    return []
  }
}

function parseLocalCsvFallback(content: string, fallbackMod: string, targetDeck: LocalDeck | null): ImportPreviewCard[] {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  const out: ImportPreviewCard[] = []
  for (const line of lines) {
    const cols = parseCsvLine(line)
    if (cols.length < 2) continue
    if (/^(word|question|title)$/i.test(cols[0])) continue
    const payload =
      fallbackMod === 'vocab'
        ? {
            word: cols[0],
            meaningZh: cols[1],
            pos: cols[2] ?? '',
            phonetic: cols[3] ?? '',
            examples: cols[4] ? [cols[4]] : [],
          }
        : fallbackMod === 'java_qa' || fallbackMod === 'csharp_qa'
        ? { question: cols[0], answerSummary: cols[1], rubricPoints: [], pitfalls: [], followUps: [] }
        : {
            prompt: cols[0],
            answer: cols[1],
            keyPoints: cols[2] ? cols[2].split(';').map((x) => x.trim()).filter(Boolean) : [],
          }
    out.push({
      title: cols[0],
      moduleType: fallbackMod,
      suggestedDeckId: targetDeck?.id ?? null,
      suggestedDeckName: targetDeck?.name ?? '本地导入卡组',
      tags: [],
      difficultyHint: 3,
      payload,
    })
  }
  return out
}

function parseLocalFallback(
  content: string,
  format: string,
  fallbackMod: string,
  targetDeck: LocalDeck | null
): ImportPreviewCard[] {
  const f = (format || 'markdown').toLowerCase()
  if (f === 'json') return parseLocalJsonFallback(content, fallbackMod, targetDeck)
  if (f === 'csv') return parseLocalCsvFallback(content, fallbackMod, targetDeck)
  return parseLocalMarkdownFallback(content, fallbackMod, targetDeck)
}

function parseLocalMarkdownFallback(content: string, fallbackMod: string, targetDeck: LocalDeck | null): ImportPreviewCard[] {
  const sections = content
    .replace(/\r\n/g, '\n')
    .split(/\n(?=#{1,3}\s+)/)
    .map((s) => s.trim())
    .filter(Boolean)

  if (sections.length === 0) return []
  return sections.map((sec) => {
    const lines = sec.split('\n')
    const title = lines[0].replace(/^#{1,3}\s+/, '').trim() || '未命名知识点'
    const body = lines.slice(1).join('\n').trim() || sec
    if (fallbackMod === 'java_qa' || fallbackMod === 'csharp_qa') {
      return {
        title,
        moduleType: fallbackMod,
        suggestedDeckId: targetDeck?.id ?? null,
        suggestedDeckName: targetDeck?.name ?? (fallbackMod === 'java_qa' ? 'Java 笔记导入' : 'C# 笔记导入'),
        tags: [],
        difficultyHint: 3,
        payload: { question: title, answerSummary: body.slice(0, 600), rubricPoints: [], pitfalls: [], followUps: [] },
      }
    }
    return {
      title,
      moduleType: fallbackMod,
      suggestedDeckId: targetDeck?.id ?? null,
      suggestedDeckName: targetDeck?.name ?? '本地导入卡组',
      tags: [],
      difficultyHint: 3,
      payload: { prompt: title, answer: body.slice(0, 800), keyPoints: [] },
    }
  })
}

function parseAiCardsJson(
  rawJson: string,
  autoDetect: boolean,
  targetDeck: LocalDeck | null,
  allDecks: LocalDeck[]
): ImportPreviewCard[] {
  try {
    const parsed = JSON.parse(rawJson)
    const list = Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed) ? parsed : []
    const validMods = new Set(MODULES_META.map((m) => m.moduleType))
    const cards: ImportPreviewCard[] = []

    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue
      const title = String(raw.title ?? '').trim()
      if (!title) continue
      let moduleType = String(raw.moduleType ?? targetDeck?.moduleType ?? 'custom_generic').toLowerCase()
      if (!autoDetect && targetDeck) moduleType = targetDeck.moduleType
      if (!validMods.has(moduleType)) moduleType = 'custom_generic'

      let suggestedDeckId: string | null = targetDeck?.id ?? null
      let suggestedDeckName: string | null = targetDeck?.name ?? (raw.suggestedDeckName ? String(raw.suggestedDeckName) : null)

      if (autoDetect && raw.suggestedDeckId && allDecks.some((d) => d.id === raw.suggestedDeckId)) {
        suggestedDeckId = String(raw.suggestedDeckId)
        suggestedDeckName = allDecks.find((d) => d.id === suggestedDeckId)?.name ?? suggestedDeckName
      }

      cards.push({
        title,
        moduleType,
        suggestedDeckId,
        suggestedDeckName,
        tags: Array.isArray(raw.tags) ? raw.tags.map(String).filter(Boolean).slice(0, 5) : [],
        difficultyHint: Math.min(5, Math.max(1, Number(raw.difficultyHint) || 3)),
        payload: raw.payload && typeof raw.payload === 'object' ? raw.payload : {},
      })
    }
    return cards
  } catch {
    return []
  }
}

function buildCompactAutoDetectPrompt(deckSummary: string): string {
  return `从笔记中拆分原子知识点并分类，仅输出合法JSON对象（无代码块/无说明）。
moduleType可选及payload必填字段：
- vocab: {word,phonetic,pos,meaningZh,rootsAffixes,examples[],synonyms[],mnemonic}
- java_qa/csharp_qa: {question,answerSummary,mnemonic,rubricPoints:[{key,description,weight}],pitfalls[],followUps[],codeSnippet}
- algorithm: {name,pattern,difficulty,coreIdea,timeComplexity,spaceComplexity,edgeCases[],templateCode,language}
- custom_generic: {prompt,answer,mnemonic,keyPoints[],notes}
易背诵与完整性铁律（严禁违背）：
1. 严禁过度精简或省略原笔记中的核心原理、触发条件、关键阈值/数值、优缺点对比或典型例子。
2. 严禁把 answerSummary / answer 压成一整段塞满顿号和括号的缩写长句。
3. answerSummary / answer 必须使用 Markdown「总-分结构」：第一行写一句核心结论/大前提；换行后用编号列表（1. 2. 3.）分层展开，每条写清「**记忆锚点**：机制/原因 + 典型示例或对比」；用 **关键词** 加粗标出最关键的术语和数字（用于挖空背诵）。
4. mnemonic 必填一句简短顺口的记忆口诀/数字框架（如“三条件破其一：断共享、断可变、并发控”）。
5. rubricPoints / keyPoints 必须完整覆盖所有要点，不丢点。
已有卡组：
${deckSummary}
规则：命中同主题同moduleType已有卡组填suggestedDeckId，否则置null并填简短中文suggestedDeckName。
输出格式：{"items":[{"title":"","moduleType":"","suggestedDeckId":null,"suggestedDeckName":"","tags":[],"difficultyHint":3,"payload":{}}]}`
}

function buildCompactTargetedPrompt(modName: string, modType: string, deckName: string): string {
  return `将文档拆分为“${modName}”（moduleType:${modType}，卡组:${deckName}）原子卡片。
仅输出合法JSON对象（无代码块）：
{"items":[{"title":"","tags":[],"difficultyHint":3,"payload":{}}]}
每点一卡，严格符合 ${modType} 字段（qa 需含 mnemonic，generic 需含 mnemonic）。
易背诵与完整性铁律：
1. 严禁过度精简或省略原笔记中的核心原理、触发条件、关键阈值/数值、优缺点对比或典型例子，严禁把答案压成塞满顿号和括号的缩写长句。
2. answerSummary / answer 必须使用 Markdown「总-分结构」：第一行核心结论，换行后用编号列表（1. 2. 3.）逐条写清「**记忆锚点**：机制/原因 + 典型示例」，并用 **关键词** 加粗核心术语和数字。
3. mnemonic 必填一句简短顺口的记忆口诀/数字框架；rubricPoints / keyPoints 完整覆盖不丢点。`
}

async function runImportJob(
  job: LocalImportJobInternal,
  input: {
    deckId?: string | null
    format?: string
    content: string
    useAiSplit: boolean
    autoDetectModule: boolean
    provider?: string | null
    model?: string | null
  },
  chunks: string[]
): Promise<void> {
  try {
    const allDecks = await listDecks()
    const targetDeck = input.deckId ? allDecks.find((d) => d.id === input.deckId) ?? null : null
    const autoDetect = input.autoDetectModule || !targetDeck

    const canUseAi = input.useAiSplit && isAnyAiConfigured()
    if (!canUseAi) {
      const localItems = parseLocalFallback(
        input.content,
        input.format ?? job.format,
        targetDeck?.moduleType ?? 'custom_generic',
        targetDeck
      )
      job.usedAi = false
      job.warning = input.useAiSplit
        ? '手机独立模式未配置 DeepSeek 密钥，已自动使用本地规则快速拆分。'
        : null
      job.items = localItems
      job.itemCount = localItems.length
      job.completedChunks = job.totalChunks
      job.status = 'completed'
      job.finishedAt = new Date().toISOString()
      job.elapsedMs = Date.now() - job.startedAtMs
      return
    }

    const deckSummary =
      allDecks.length > 0 ? allDecks.map((d) => `- ${d.id}: ${d.name} (${d.moduleType})`).join('\n') : '无'
    const systemPrompt = autoDetect
      ? buildCompactAutoDetectPrompt(deckSummary)
      : buildCompactTargetedPrompt(
          getModuleMeta(targetDeck!.moduleType).displayName,
          targetDeck!.moduleType,
          targetDeck!.name
        )

    const concurrency = 4
    let cursor = 0
    let failedChunks = 0

    const worker = async () => {
      while (!job.cancelled) {
        const idx = cursor++
        if (idx >= chunks.length) break
        const chunk = chunks[idx]
        const userPrompt = chunks.length > 1 ? `分片${idx + 1}/${chunks.length}：\n${chunk}` : chunk

        const res = await completeJson(
          [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          {
            model: input.model || undefined,
            timeoutMs: 110_000,
            scene: '智能导入',
            signal: job.abortController.signal,
          }
        )

        if (job.cancelled) break
        if (!job.usedProvider && res.usedProvider) job.usedProvider = res.usedProvider
        if (!job.usedModel && res.usedModel) job.usedModel = res.usedModel

        if (res.success && res.rawJson) {
          job.usedAi = true
          const cards = parseAiCardsJson(res.rawJson, autoDetect, targetDeck, allDecks)
          for (const card of cards) {
            const key = card.title.toLowerCase().replace(/\s+/g, '')
            if (!key || !job.seenTitles.has(key)) {
              if (key) job.seenTitles.add(key)
              job.items.push(card)
            }
          }
          job.itemCount = job.items.length
        } else {
          failedChunks++
        }
        job.completedChunks++
        job.elapsedMs = Date.now() - job.startedAtMs
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, chunks.length) }, () => worker()))

    if (job.cancelled) {
      job.status = 'cancelled'
      job.finishedAt = new Date().toISOString()
      job.elapsedMs = Date.now() - job.startedAtMs
      return
    }

    if (job.items.length === 0) {
      const localItems = parseLocalFallback(
        input.content,
        input.format ?? job.format,
        targetDeck?.moduleType ?? 'custom_generic',
        targetDeck
      )
      job.items = localItems
      job.itemCount = localItems.length
      job.warning = 'AI 未提取出有效知识点，已自动回退为本地规则拆分。'
    } else if (failedChunks > 0) {
      job.warning = `有 ${failedChunks}/${chunks.length} 个分片解析失败，已保留其余分片提取结果。`
    }

    job.status = 'completed'
    job.finishedAt = new Date().toISOString()
    job.elapsedMs = Date.now() - job.startedAtMs
  } catch (e: any) {
    job.status = job.cancelled ? 'cancelled' : 'failed'
    job.error = e?.message ?? '后台解析失败'
    job.finishedAt = new Date().toISOString()
    job.elapsedMs = Date.now() - job.startedAtMs
  }
}

export const localBackend = {
  async health() {
    const decks = await listDecks()
    const items = await listItems()
    return { status: 'ok', sqlite: 'local-indexeddb', decks: decks.length, items: items.length }
  },

  async getModules() {
    return MODULES_META
  },

  async getSettings(): Promise<SettingsResponse> {
    const prefs = await getPreferences()
    const ai = getRuntimeConfig().ai
    const hasKey = Boolean(ai.deepseekApiKey.trim())
    return {
      preferences: prefs,
      ai: {
        configured: hasKey,
        hasCustomKey: hasKey,
        baseUrl: ai.deepseekBaseUrl,
        chatModel: ai.deepseekChatModel,
        reasonerModel: ai.deepseekReasonerModel,
      },
    }
  },

  async updateDeepSeekSettings(body: {
    apiKey?: string
    clearApiKey?: boolean
    baseUrl?: string
    chatModel?: string
    reasonerModel?: string
  }): Promise<DeepSeekConfig> {
    const patch: Record<string, any> = {}
    if (body.clearApiKey) {
      patch.deepseekApiKey = ''
    } else if (body.apiKey && body.apiKey.trim()) {
      patch.deepseekApiKey = body.apiKey.trim()
    }
    if (body.baseUrl !== undefined && body.baseUrl.trim()) patch.deepseekBaseUrl = body.baseUrl.trim()
    if (body.chatModel !== undefined && body.chatModel.trim()) patch.deepseekChatModel = body.chatModel.trim()
    if (body.reasonerModel !== undefined && body.reasonerModel.trim()) patch.deepseekReasonerModel = body.reasonerModel.trim()
    const cfg = updateStandaloneAiConfig(patch)
    const hasKey = Boolean(cfg.ai.deepseekApiKey.trim())
    return {
      configured: hasKey,
      hasCustomKey: hasKey,
      baseUrl: cfg.ai.deepseekBaseUrl,
      chatModel: cfg.ai.deepseekChatModel,
      reasonerModel: cfg.ai.deepseekReasonerModel,
    }
  },

  async updateSettings(body: Partial<SettingsResponse['preferences']>) {
    return savePreferences(body)
  },

  async testAi(): Promise<AiConnectionTestResult> {
    return testAiConnection()
  },

  async getDeepSeekBalance(): Promise<DeepSeekBalanceResult> {
    return fetchDeepSeekBalance()
  },

  async getDeepSeekUsage(): Promise<AiUsageSummary> {
    return getLocalUsageSummary()
  },

  async clearDeepSeekUsage(): Promise<void> {
    clearLocalUsageLogs()
  },

  async getDecks(): Promise<DeckSummary[]> {
    const [decks, items] = await Promise.all([listDecks(), listItems()])
    const nowMs = Date.now()
    return decks.map((d) => toDeckSummary(d, items, nowMs))
  },

  async createDeck(body: {
    name: string
    description: string
    moduleType: string
    dailyNewLimit: number
    targetRetention: number
  }): Promise<DeckSummary> {
    const nowIso = new Date().toISOString()
    const deck: LocalDeck = {
      id: uid('deck'),
      name: body.name.trim(),
      description: body.description?.trim() ?? '',
      moduleType: body.moduleType || 'custom_generic',
      dailyNewLimit: Math.min(200, Math.max(1, Math.round(body.dailyNewLimit || 20))),
      targetRetention: Math.min(0.99, Math.max(0.7, body.targetRetention || 0.9)),
      createdAt: nowIso,
      updatedAt: nowIso,
    }
    await putDeck(deck)
    return toDeckSummary(deck, [], Date.now())
  },

  async updateDeck(
    id: string,
    body: {
      name?: string
      description?: string
      dailyNewLimit?: number
      targetRetention?: number
    }
  ): Promise<DeckSummary> {
    const [decks, items] = await Promise.all([listDecks(), listItems()])
    const deck = decks.find((d) => d.id === id)
    if (!deck) throw new Error('卡组不存在')
    const updated: LocalDeck = {
      ...deck,
      name: body.name !== undefined && body.name.trim() ? body.name.trim() : deck.name,
      description: body.description !== undefined ? body.description.trim() : deck.description,
      dailyNewLimit:
        body.dailyNewLimit !== undefined
          ? Math.min(200, Math.max(1, Math.round(body.dailyNewLimit)))
          : deck.dailyNewLimit,
      targetRetention:
        body.targetRetention !== undefined
          ? Math.min(0.99, Math.max(0.7, body.targetRetention))
          : deck.targetRetention,
      updatedAt: new Date().toISOString(),
    }
    await putDeck(updated)
    return toDeckSummary(updated, items, Date.now())
  },

  async deleteDeck(id: string): Promise<void> {
    await deleteDeckCascade(id)
  },

  async getStudyPlan(): Promise<StudyPlanConfig> {
    const raw = (await getStudyPlanRaw()) as Partial<StudyPlanConfig> | undefined
    return normalizeStudyPlan(raw, new Date())
  },

  async saveStudyPlan(plan: StudyPlanConfig): Promise<StudyPlanConfig> {
    const normalized = normalizeStudyPlan(plan, new Date())
    normalized.updatedAt = new Date().toISOString()
    await saveStudyPlanRaw(normalized)
    return normalized
  },

  async toggleStudyPlanTask(body: { date: string; taskId: string; completed: boolean }): Promise<StudyPlanConfig> {
    const current = await localBackend.getStudyPlan()
    const updated = toggleTaskInPlan(current, body.date, body.taskId, body.completed, new Date())
    await saveStudyPlanRaw(updated)
    return updated
  },

  async addStudyPlanDateTask(body: { date: string; task: Partial<StudyScheduleTask> }): Promise<StudyPlanConfig> {
    const current = await localBackend.getStudyPlan()
    const updated = addDateTaskToPlan(current, body.date, body.task, new Date())
    await saveStudyPlanRaw(updated)
    return updated
  },

  async removeStudyPlanDateTask(date: string, taskId: string): Promise<StudyPlanConfig> {
    const current = await localBackend.getStudyPlan()
    const updated = removeDateTaskFromPlan(current, date, taskId, new Date())
    await saveStudyPlanRaw(updated)
    return updated
  },

  async carryOverStudyPlanTasks(body: {
    fromDate: string
    toDate: string
  }): Promise<{ plan: StudyPlanConfig; addedCount: number }> {
    const current = await localBackend.getStudyPlan()
    const res = carryOverUnfinishedInPlan(current, body.fromDate, body.toDate, new Date())
    await saveStudyPlanRaw(res.plan)
    return res
  },

  async getItems(params?: { deckId?: string; keyword?: string; tag?: string; pageSize?: number }) {
    let items = await listItems()
    if (params?.deckId) items = items.filter((i) => i.deckId === params.deckId)
    if (params?.tag) {
      const target = params.tag.trim().toLowerCase()
      items = items.filter((i) => i.tags.some((t) => t.toLowerCase() === target))
    }
    if (params?.keyword) {
      const kw = params.keyword.trim().toLowerCase()
      items = items.filter(
        (i) =>
          i.title.toLowerCase().includes(kw) ||
          JSON.stringify(i.payload).toLowerCase().includes(kw) ||
          i.tags.some((t) => t.toLowerCase().includes(kw))
      )
    }
    const total = items.length
    const sliced = params?.pageSize ? items.slice(0, params.pageSize) : items
    return { total, items: sliced }
  },

  async createItem(body: {
    deckId: string
    title: string
    moduleType?: string
    tags?: string[]
    payload: Record<string, any>
    difficultyHint?: number
  }): Promise<KnowledgeItemDto> {
    const decks = await listDecks()
    const deck = decks.find((d) => d.id === body.deckId)
    const now = new Date()
    const item: KnowledgeItemDto = {
      id: uid('item'),
      deckId: body.deckId,
      moduleType: body.moduleType || deck?.moduleType || 'custom_generic',
      title: body.title.trim(),
      tags: body.tags ?? [],
      payload: body.payload ?? {},
      difficultyHint: body.difficultyHint ?? 3,
      sourceRef: 'manual',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      memoryState: createInitialMemoryState(now),
    }
    await putItem(item)
    return item
  },

  async updateItem(
    id: string,
    body: {
      title?: string
      tags?: string[]
      payload?: Record<string, any>
      difficultyHint?: number
      sourceRef?: string
    }
  ): Promise<KnowledgeItemDto> {
    const item = await getItem(id)
    if (!item) throw new Error('知识点不存在')
    if (body.title !== undefined && body.title.trim()) item.title = body.title.trim()
    if (body.tags !== undefined) item.tags = body.tags
    if (body.payload !== undefined) item.payload = body.payload
    if (body.difficultyHint !== undefined) item.difficultyHint = Math.min(5, Math.max(1, body.difficultyHint))
    if (body.sourceRef !== undefined) item.sourceRef = body.sourceRef
    item.updatedAt = new Date().toISOString()
    await putItem(item)
    return item
  },

  async optimizeItemMemory(id: string): Promise<KnowledgeItemDto> {
    if (!isAnyAiConfigured()) {
      throw new Error('未配置 DeepSeek API Key，请先在设置页填写后再使用 AI 优化。')
    }
    const item = await getItem(id)
    if (!item) throw new Error('知识点不存在')

    const mod = (item.moduleType ?? '').toLowerCase()
    const p = item.payload ?? {}
    let systemPrompt = ''
    let userPrompt = ''

    if (mod === 'java_qa' || mod === 'csharp_qa') {
      const rubricPoints = Array.isArray(p.rubricPoints) ? p.rubricPoints : []
      const rubricText =
        rubricPoints.length > 0
          ? rubricPoints.map((r: any) => `- ${r.key} (权重${r.weight ?? 1}): ${r.description}`).join('\n')
          : '（暂无）'
      const pitfallsText = Array.isArray(p.pitfalls) && p.pitfalls.length > 0 ? p.pitfalls.join('；') : '（暂无）'
      const followUpsText = Array.isArray(p.followUps) && p.followUps.length > 0 ? p.followUps.join('；') : '（暂无）'
      systemPrompt = `你是擅长把技术面试题整理成“极易复习背诵版”的知识工程师。
任务：将给定的问答卡片改写为**完整、不省略细节、结构清晰、一眼能记住**的易背版本。
铁律：
1. 绝不省略现有 answerSummary 与 rubricPoints 中的任何核心细节、数值、阈值、条件或案例；如现有内容太干瘪，适当补足“为什么/怎么做”的逻辑衔接让背诵更顺畅。
2. 严禁把答案压成一整段塞满顿号和括号的缩写长句。
3. answerSummary 必须使用 Markdown「总-分结构」：第一行写一句核心结论/大前提；换行后用编号列表（1. 2. 3.）分层展开，每条写清「**记忆锚点**：机制/原因 + 典型示例或对比」；用 **关键词** 加粗标出最关键的术语、条件和数字（用于前端点击挖空背诵）。
4. mnemonic 必填一句简短顺口的记忆口诀/数字框架（不超过30字）。
5. rubricPoints 完整覆盖全部要点（保留或细化 key、description、weight）；pitfalls 列出 1~3 条常见坑。
6. 只输出严格合法的 JSON 对象，不要包含 Markdown 代码块或说明文字：
{"mnemonic":"","answerSummary":"","rubricPoints":[{"key":"","description":"","weight":20}],"pitfalls":[""]}`
      userPrompt = `标题：${item.title}
问题：${p.question ?? item.title}
现有参考答案：${p.answerSummary ?? ''}
现有得分要点：
${rubricText}
现有易错点：${pitfallsText}
常见追问：${followUpsText}
示例代码：${p.codeSnippet || '无'}`
    } else if (mod === 'algorithm') {
      const edgeCases = Array.isArray(p.edgeCases) ? p.edgeCases : []
      systemPrompt = `你是算法面试教练。请将给定算法题的核心思路优化为分步骤、极易记忆与复述的 Markdown 版本。
要求：
1. 保留原有套路与复杂度信息，不省略关键不变量与边界条件。
2. coreIdea 使用 Markdown「总-分结构」：先一句核心套路总结，再换行用编号步骤（1. 2. 3.）说明状态/指针维护与终止条件，用 **关键词** 加粗核心操作与变量。
3. edgeCases 完整列出 2~4 条常见边界条件。
4. 只输出严格合法 JSON 对象（无代码块）：
{"coreIdea":"","edgeCases":[""]}`
      userPrompt = `题目：${p.name ?? item.title}（${item.title}）
套路：${p.pattern ?? ''}
时间复杂度：${p.timeComplexity ?? ''} / 空间复杂度：${p.spaceComplexity ?? ''}
现有核心思路：${p.coreIdea ?? ''}
现有边界条件：${edgeCases.join('；')}`
    } else if (mod === 'vocab') {
      const examples = Array.isArray(p.examples) ? p.examples : []
      systemPrompt = `你是英语词汇记忆专家。请补全并优化该单词的助记信息，让复习时一眼记住。
只输出严格合法 JSON 对象（无代码块）：
{"mnemonic":"生动形象的助记法","rootsAffixes":"词根词缀拆解（如无则留空）","examples":["1~2句贴合工程或日常场景的自然例句"]}`
      userPrompt = `单词：${p.word ?? item.title}（${p.pos ?? ''} ${p.meaningZh ?? ''}）
现有词根词缀：${p.rootsAffixes ?? ''}
现有助记：${p.mnemonic ?? ''}
现有例句：${examples.join(' / ')}`
    } else {
      const kps = Array.isArray(p.keyPoints) ? p.keyPoints : []
      const kpText = kps.length > 0 ? kps.map((k: string) => `- ${k}`).join('\n') : '（暂无）'
      systemPrompt = `你是擅长把知识卡片整理成“极易复习背诵版”的知识工程师。
铁律：
1. 绝不省略现有 answer 与 keyPoints 中的任何核心细节、数值、条件或例子；如原内容过于压缩，补足必要的逻辑衔接让背诵更顺畅。
2. 严禁把答案压成一整段塞满顿号和括号的缩写长句。
3. answer 必须使用 Markdown「总-分结构」：第一行写核心结论，换行后用编号列表（1. 2. 3.）逐条写清「**记忆锚点**：说明/原因 + 示例」，并用 **关键词** 加粗核心术语和数字（用于挖空背诵）。
4. mnemonic 必填一句简短顺口的记忆口诀/数字框架。
5. keyPoints 完整覆盖所有要点，不丢点；notes 保留或补充 1 句复习提醒。
6. 只输出严格合法 JSON 对象（无代码块）：
{"mnemonic":"","answer":"","keyPoints":[""],"notes":""}`
      userPrompt = `标题：${item.title}
问题：${p.prompt ?? item.title}
现有参考答案：${p.answer ?? ''}
现有关键要点：
${kpText}
现有备注：${p.notes ?? ''}`
    }

    const res = await completeJson(
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      { timeoutMs: 60_000, scene: '记忆优化' }
    )

    if (!res.success || !res.rawJson) {
      throw new Error(`AI 优化失败：${res.errorMessage || 'AI 服务暂时不可用，请稍后重试。'}`)
    }

    let parsed: Record<string, any>
    try {
      parsed = JSON.parse(stripCodeFences(res.rawJson))
    } catch {
      throw new Error('AI 返回格式解析失败，原内容未修改。')
    }

    const nextPayload: Record<string, any> = { ...p }
    if (mod === 'java_qa' || mod === 'csharp_qa') {
      if (typeof parsed.answerSummary === 'string' && parsed.answerSummary.trim()) {
        nextPayload.answerSummary = parsed.answerSummary.trim()
      }
      if (typeof parsed.mnemonic === 'string' && parsed.mnemonic.trim()) {
        nextPayload.mnemonic = parsed.mnemonic.trim()
      }
      if (Array.isArray(parsed.rubricPoints) && parsed.rubricPoints.length > 0) {
        nextPayload.rubricPoints = parsed.rubricPoints
          .filter((r: any) => r && (r.key || r.description))
          .map((r: any) => ({
            key: String(r.key ?? '').trim(),
            description: String(r.description ?? '').trim(),
            weight: Number(r.weight) || 1,
          }))
      }
      if (Array.isArray(parsed.pitfalls) && parsed.pitfalls.length > 0) {
        nextPayload.pitfalls = parsed.pitfalls.map(String).map((s: string) => s.trim()).filter(Boolean)
      }
    } else if (mod === 'algorithm') {
      if (typeof parsed.coreIdea === 'string' && parsed.coreIdea.trim()) {
        nextPayload.coreIdea = parsed.coreIdea.trim()
      }
      if (Array.isArray(parsed.edgeCases) && parsed.edgeCases.length > 0) {
        nextPayload.edgeCases = parsed.edgeCases.map(String).map((s: string) => s.trim()).filter(Boolean)
      }
    } else if (mod === 'vocab') {
      if (typeof parsed.mnemonic === 'string' && parsed.mnemonic.trim()) {
        nextPayload.mnemonic = parsed.mnemonic.trim()
      }
      if (typeof parsed.rootsAffixes === 'string' && parsed.rootsAffixes.trim()) {
        nextPayload.rootsAffixes = parsed.rootsAffixes.trim()
      }
      if (Array.isArray(parsed.examples) && parsed.examples.length > 0) {
        nextPayload.examples = parsed.examples.map(String).map((s: string) => s.trim()).filter(Boolean)
      }
    } else {
      if (typeof parsed.answer === 'string' && parsed.answer.trim()) {
        nextPayload.answer = parsed.answer.trim()
      }
      if (typeof parsed.mnemonic === 'string' && parsed.mnemonic.trim()) {
        nextPayload.mnemonic = parsed.mnemonic.trim()
      }
      if (Array.isArray(parsed.keyPoints) && parsed.keyPoints.length > 0) {
        nextPayload.keyPoints = parsed.keyPoints.map(String).map((s: string) => s.trim()).filter(Boolean)
      }
      if (typeof parsed.notes === 'string' && parsed.notes.trim()) {
        nextPayload.notes = parsed.notes.trim()
      }
    }

    item.payload = nextPayload
    item.updatedAt = new Date().toISOString()
    await putItem(item)
    return item
  },

  async quickReviewItem(id: string, finalRating: number, durationMs = 0) {
    if (finalRating < 1 || finalRating > 4) throw new Error('评级必须是 1~4 之间的整数')
    const [item, decks, prefs] = await Promise.all([getItem(id), listDecks(), getPreferences()])
    if (!item) throw new Error('知识点不存在')
    const now = new Date()
    const deck = decks.find((d) => d.id === item.deckId)
    const targetRetention = deck?.targetRetention ?? prefs.targetRetention
    const currentMs = item.memoryState ?? createInitialMemoryState(now)
    const nextMs = reviewMemory(currentMs, finalRating, now, targetRetention)
    item.memoryState = nextMs
    item.updatedAt = now.toISOString()
    await putItem(item)

    const sessionId = `quick-review-${localDateKey(now).replace(/-/g, '')}`
    await addReviewLog({
      id: uid('log'),
      sessionId,
      itemId: item.id,
      quizType: 'Flashcard',
      promptSnapshot: '',
      userAnswer: '',
      hintUsedCount: 0,
      suggestedRating: finalRating,
      finalRating,
      score: null,
      isSelfEvalFallback: true,
      missedPoints: [],
      durationMs,
      reviewedAt: now.toISOString(),
    })

    return {
      memoryState: nextMs,
      nextIntervalText: formatInterval(new Date(nextMs.dueAt).getTime() - now.getTime()),
    }
  },

  async deleteItem(id: string): Promise<void> {
    await deleteItemCascade(id)
  },

  async startUploadImportJob(formData: FormData): Promise<ImportJobState> {
    const file = formData.get('file')
    if (!(file instanceof File)) throw new Error('请选择要导入的文件')
    const ext = file.name.includes('.') ? `.${file.name.split('.').pop()!.toLowerCase()}` : ''
    if (!ALLOWED_IMPORT_EXTS.has(ext)) {
      throw new Error('仅支持 .md / .markdown / .txt / .csv / .json 文件')
    }
    if (file.size > MAX_IMPORT_BYTES) {
      throw new Error('文件大小不能超过 2 MB')
    }
    const content = await file.text()
    const format = ext === '.json' ? 'json' : ext === '.csv' ? 'csv' : 'markdown'
    return localBackend.startTextImportJob({
      deckId: (formData.get('deckId') as string | null) || null,
      format,
      content,
      useAiSplit: formData.get('useAiSplit') !== 'false',
      autoDetectModule: formData.get('autoDetectModule') !== 'false',
      fileName: file.name,
      provider: (formData.get('provider') as string | null) || null,
      model: (formData.get('model') as string | null) || null,
    })
  },

  async startTextImportJob(body: {
    deckId?: string | null
    format: string
    content: string
    useAiSplit: boolean
    autoDetectModule: boolean
    fileName?: string | null
    provider?: string | null
    model?: string | null
  }): Promise<ImportJobState> {
    const normalizedFormat = (body.format || 'markdown').trim().toLowerCase()
    const safeFormat = normalizedFormat === 'text' ? 'markdown' : normalizedFormat
    const chunks = safeFormat === 'markdown' ? splitMarkdownChunks(body.content, 3500) : [body.content]
    const safeChunks = chunks.length > 0 ? chunks : [body.content]
    const jobId = uid('job')
    const job: LocalImportJobInternal = {
      jobId,
      fileName: body.fileName ?? null,
      format: safeFormat,
      status: 'running',
      autoDetectModule: body.autoDetectModule,
      useAiSplit: body.useAiSplit,
      usedAi: false,
      usedProvider: null,
      usedModel: null,
      totalChunks: safeChunks.length,
      completedChunks: 0,
      itemCount: 0,
      elapsedMs: 0,
      warning: null,
      error: null,
      createdAt: new Date().toISOString(),
      finishedAt: null,
      items: [],
      startedAtMs: Date.now(),
      cancelled: false,
      abortController: new AbortController(),
      seenTitles: new Set(),
    }
    importJobs.set(jobId, job)
    void runImportJob(job, { ...body, format: safeFormat }, safeChunks)
    return { ...job, items: [] }
  },

  async getImportJob(jobId: string): Promise<ImportJobState> {
    const job = importJobs.get(jobId)
    if (!job) throw new Error('解析任务不存在或已过期')
    return {
      jobId: job.jobId,
      fileName: job.fileName,
      format: job.format,
      status: job.status,
      autoDetectModule: job.autoDetectModule,
      useAiSplit: job.useAiSplit,
      usedAi: job.usedAi,
      usedProvider: job.usedProvider,
      usedModel: job.usedModel,
      totalChunks: job.totalChunks,
      completedChunks: job.completedChunks,
      itemCount: job.itemCount,
      elapsedMs: job.status === 'running' ? Date.now() - job.startedAtMs : job.elapsedMs,
      warning: job.warning,
      error: job.error,
      createdAt: job.createdAt,
      finishedAt: job.finishedAt,
      items: [...job.items],
    }
  },

  async cancelImportJob(jobId: string) {
    const job = importJobs.get(jobId)
    if (!job || job.status !== 'running') return { cancelled: false }
    job.cancelled = true
    job.status = 'cancelled'
    job.finishedAt = new Date().toISOString()
    job.abortController.abort()
    return { cancelled: true }
  },

  async commitImport(body: {
    defaultDeckId?: string | null
    autoCreateDecks: boolean
    items: ImportCommitItem[]
  }): Promise<ImportCommitResponse> {
    const decks = await listDecks()
    const createdDecks: { id: string; name: string; moduleType: string }[] = []
    const errors: string[] = []
    let imported = 0
    let failed = 0

    for (const raw of body.items) {
      try {
        let deck = raw.deckId ? decks.find((d) => d.id === raw.deckId) : undefined
        if (!deck && raw.suggestedDeckName && body.autoCreateDecks) {
          const targetMod = (raw.moduleType || 'custom_generic').toLowerCase()
          const targetName = raw.suggestedDeckName.trim().toLowerCase()
          deck = decks.find(
            (d) =>
              d.name.trim().toLowerCase() === targetName &&
              d.moduleType.toLowerCase() === targetMod
          )
          if (!deck) {
            const nowIso = new Date().toISOString()
            deck = {
              id: uid('deck'),
              name: raw.suggestedDeckName.trim(),
              description: '智能导入自动创建',
              moduleType: raw.moduleType || 'custom_generic',
              dailyNewLimit: 20,
              targetRetention: 0.9,
              createdAt: nowIso,
              updatedAt: nowIso,
            }
            await putDeck(deck)
            decks.push(deck)
            createdDecks.push({ id: deck.id, name: deck.name, moduleType: deck.moduleType })
          }
        }
        if (!deck && body.defaultDeckId) deck = decks.find((d) => d.id === body.defaultDeckId)
        if (!deck) deck = decks[0]
        if (!deck) throw new Error('无可用卡组，请先创建卡组')

        const now = new Date()
        await putItem({
          id: uid('item'),
          deckId: deck.id,
          moduleType: raw.moduleType || deck.moduleType,
          title: raw.title.trim() || '未命名知识点',
          tags: raw.tags ?? [],
          payload: raw.payload ?? {},
          difficultyHint: raw.difficultyHint || 3,
          sourceRef: 'import',
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
          memoryState: createInitialMemoryState(now),
        })
        imported++
      } catch (e: any) {
        failed++
        errors.push(e?.message ?? '入库失败')
      }
    }

    return { imported, failed, createdDecks, errors }
  },

  async getActiveSession(): Promise<{ session: ActiveSessionSummary | null }> {
    const [sessions, decks] = await Promise.all([listSessions(), listDecks()])
    const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000
    const candidates = sessions
      .filter(
        (s) =>
          !s.finishedAt &&
          s.completedCount < s.queueItemIds.length &&
          s.queueItemIds.length > 0 &&
          s.mode !== 'Review' &&
          new Date(s.createdAt).getTime() >= cutoffMs
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    const active = candidates[0]
    if (!active) return { session: null }
    const deckName = active.deckId ? decks.find((d) => d.id === active.deckId)?.name ?? null : null
    return {
      session: {
        id: active.id,
        mode: active.mode,
        deckId: active.deckId ?? null,
        deckName,
        totalCount: active.queueItemIds.length,
        completedCount: active.completedCount,
        startedAt: active.createdAt,
      },
    }
  },

  async abandonSession(sessionId: string): Promise<{ abandoned: boolean }> {
    const session = await getSession(sessionId)
    if (!session) throw new Error('学习会话不存在')
    session.finishedAt = session.finishedAt || new Date().toISOString()
    await putSession(session)
    return { abandoned: true }
  },

  async createSession(body: {
    mode?: string
    deckId?: string
    tags?: string[]
    limit?: number
    updateFsrs?: boolean
    itemIds?: string[]
    mistakesOnly?: boolean
  }) {
    const [items, decks, logs, prefs] = await Promise.all([
      listItems(),
      listDecks(),
      listReviewLogs(),
      getPreferences(),
    ])
    const mode = body.mode || 'Daily'
    const now = new Date()

    let pool = items
    if (body.deckId) pool = pool.filter((i) => i.deckId === body.deckId)
    if (body.itemIds && body.itemIds.length > 0) {
      const set = new Set(body.itemIds)
      pool = pool.filter((i) => set.has(i.id))
    }
    if (body.tags && body.tags.length > 0) {
      const wanted = new Set(body.tags.map((t) => t.toLowerCase()))
      pool = pool.filter((i) => i.tags.some((t) => wanted.has(t.toLowerCase())))
    }

    if (pool.length === 0) {
      throw new Error('当前筛选条件下没有可学习的知识点')
    }

    const sortedLogs = logs
      .slice()
      .sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt))
    const logsByItem = new Map<string, typeof logs>()
    for (const log of sortedLogs) {
      const list = logsByItem.get(log.itemId) ?? []
      list.push(log)
      logsByItem.set(log.itemId, list)
    }

    if (body.mistakesOnly) {
      pool = pool.filter(
        (i) =>
          evaluateMistakeStatus(
            i.memoryState?.state ?? 'New',
            i.memoryState?.lapses ?? 0,
            logsByItem.get(i.id) ?? []
          ).isActiveMistake
      )
      if (pool.length === 0) {
        throw new Error('当前筛选条件下没有待强化错题')
      }
    }

    const lastRatingByItem = new Map<string, number>()
    for (const log of sortedLogs) {
      if (!lastRatingByItem.has(log.itemId)) lastRatingByItem.set(log.itemId, log.finalRating)
    }

    const deckDailyLimit = body.deckId
      ? decks.find((d) => d.id === body.deckId)?.dailyNewLimit ?? prefs.dailyNewLimit
      : prefs.dailyNewLimit

    const candidates = pool.map((i) => ({
      itemId: i.id,
      deckId: i.deckId,
      state: i.memoryState?.state ?? 'New',
      dueAt: i.memoryState?.dueAt ?? now.toISOString(),
      lastReviewAt: i.memoryState?.lastReviewAt ?? null,
      createdAt: i.createdAt,
      lapses: i.memoryState?.lapses ?? 0,
      lastFinalRating: lastRatingByItem.get(i.id) ?? null,
    }))

    let queue = buildStudyQueue(candidates, mode, deckDailyLimit, body.limit, now)
    if (queue.length === 0 && mode !== 'Cram') {
      queue = buildStudyQueue(candidates, 'Cram', deckDailyLimit, body.limit, now)
    }

    if (queue.length === 0) {
      throw new Error('当前筛选条件下没有可学习的知识点')
    }

    const session = {
      id: uid('sess'),
      mode,
      deckId: body.deckId ?? null,
      updateFsrs: body.updateFsrs !== false,
      mistakesOnly: Boolean(body.mistakesOnly),
      queueItemIds: queue,
      completedCount: 0,
      createdAt: now.toISOString(),
      finishedAt: null,
    }
    await putSession(session)
    return { id: session.id, mode: session.mode, totalCount: queue.length, completedCount: 0 }
  },

  async getNextQuestion(sessionId: string, quizTypeOverride?: string): Promise<SessionNextResponse> {
    const session = await getSession(sessionId)
    if (!session) throw new Error('学习会话不存在')

    if (session.completedCount >= session.queueItemIds.length) {
      if (!session.finishedAt) {
        session.finishedAt = new Date().toISOString()
        await putSession(session)
      }
      return {
        done: true,
        sessionId,
        mode: session.mode,
        totalCount: session.queueItemIds.length,
        completedCount: session.completedCount,
      }
    }

    const itemId = session.queueItemIds[session.completedCount]
    const [item, decks, prefs] = await Promise.all([getItem(itemId), listDecks(), getPreferences()])
    if (!item) {
      session.completedCount++
      await putSession(session)
      return localBackend.getNextQuestion(sessionId, quizTypeOverride)
    }

    const deck = decks.find((d) => d.id === item.deckId)
    const meta = getModuleMeta(item.moduleType)
    const activeQuizType =
      quizTypeOverride && meta.supportedQuizTypes.includes(quizTypeOverride)
        ? quizTypeOverride
        : session.mode === 'Feynman' && meta.supportedQuizTypes.includes('Feynman')
        ? 'Feynman'
        : session.mode === 'Interview' && meta.supportedQuizTypes.includes('OpenQa')
        ? 'OpenQa'
        : meta.defaultQuizType

    const ms = item.memoryState ?? createInitialMemoryState(new Date())
    const intervals = previewIntervals(ms, new Date(), deck?.targetRetention ?? prefs.targetRetention)

    return {
      done: false,
      sessionId,
      mode: session.mode,
      index: session.completedCount,
      totalCount: session.queueItemIds.length,
      completedCount: session.completedCount,
      item: {
        id: item.id,
        deckId: item.deckId,
        deckName: deck?.name ?? '默认卡组',
        moduleType: item.moduleType,
        moduleDisplayName: meta.displayName,
        title: item.title,
        tags: item.tags,
        supportedQuizTypes: meta.supportedQuizTypes,
        activeQuizType,
        state: ms.state,
        reps: ms.reps,
        lapses: ms.lapses,
      },
      quiz: generateQuiz(item.moduleType, item.title, item.payload, activeQuizType),
      intervalPreviews: intervals,
    }
  },

  async requestHint(_sessionId: string, itemId: string, level: number) {
    const item = await getItem(itemId)
    if (!item) throw new Error('知识点不存在')
    const hint = buildHint(item.moduleType, item.title, item.payload, level)
    return { level, hint, hintUsedCount: Math.min(3, Math.max(1, level)) }
  },

  async submitAnswer(
    _sessionId: string,
    body: { itemId: string; quizType?: string; answer: string; hintUsedCount: number; durationMs: number }
  ): Promise<AnswerResponse> {
    const item = await getItem(body.itemId)
    if (!item) throw new Error('知识点不存在')
    const meta = getModuleMeta(item.moduleType)
    const qt = body.quizType || meta.defaultQuizType
    const evaluation = await evaluateAnswer(
      item.moduleType,
      item.title,
      item.payload,
      qt,
      body.answer,
      body.hintUsedCount
    )
    return {
      evaluation,
      hintUsedCount: body.hintUsedCount,
      referencePayload: item.payload,
    }
  },

  async revealAnswer(_sessionId: string, itemId: string) {
    const item = await getItem(itemId)
    if (!item) throw new Error('知识点不存在')
    return { referencePayload: item.payload }
  },

  async confirmRating(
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
  ) {
    if (!Number.isInteger(body.finalRating) || body.finalRating < 1 || body.finalRating > 4) {
      throw new Error('评级必须是 1~4 之间的整数')
    }
    const [session, item, decks, prefs] = await Promise.all([
      getSession(sessionId),
      getItem(body.itemId),
      listDecks(),
      getPreferences(),
    ])
    if (!session) throw new Error('学习会话不存在')
    if (!item) throw new Error('知识点不存在')
    if (session.completedCount >= session.queueItemIds.length) {
      throw new Error('本轮抽查已完成，请勿重复提交评级')
    }

    const now = new Date()
    const deck = decks.find((d) => d.id === item.deckId)
    const targetRetention = deck?.targetRetention ?? prefs.targetRetention
    const currentMs = item.memoryState ?? createInitialMemoryState(now)
    const nextMs = session.updateFsrs ? reviewMemory(currentMs, body.finalRating, now, targetRetention) : currentMs

    if (session.updateFsrs) {
      item.memoryState = nextMs
      item.updatedAt = now.toISOString()
      await putItem(item)
    }

    await addReviewLog({
      id: uid('log'),
      sessionId,
      itemId: item.id,
      quizType: body.quizType || getModuleMeta(item.moduleType).defaultQuizType,
      promptSnapshot: body.promptSnapshot,
      userAnswer: body.userAnswer,
      hintUsedCount: body.hintUsedCount,
      suggestedRating: body.evaluation?.suggestedRating ?? body.finalRating,
      finalRating: body.finalRating,
      score: body.evaluation?.score ?? null,
      isSelfEvalFallback: Boolean(body.evaluation?.isSelfEvalFallback),
      missedPoints: body.evaluation?.missedPoints ?? [],
      durationMs: body.durationMs,
      reviewedAt: now.toISOString(),
    })

    let requeued = false
    if (body.requeueOnAgain && body.finalRating === 1) {
      const count = session.queueItemIds.filter((x) => x === item.id).length
      if (count < 2) {
        session.queueItemIds.push(item.id)
        requeued = true
      }
    }

    session.completedCount = Math.min(session.queueItemIds.length, session.completedCount + 1)
    const sessionFinished = session.completedCount >= session.queueItemIds.length
    if (sessionFinished) session.finishedAt = now.toISOString()
    await putSession(session)

    return {
      completedCount: session.completedCount,
      totalCount: session.queueItemIds.length,
      sessionFinished,
      requeued,
      nextState: {
        state: nextMs.state,
        nextIntervalText: formatInterval(new Date(nextMs.dueAt).getTime() - now.getTime()),
      },
    }
  },

  async streamFollowup(
    _sessionId: string,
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
  ) {
    const item = await getItem(body.itemId)
    if (!item) throw new Error('知识点不存在')
    const msgs = buildFollowupMessages(item.moduleType, item.title, item.payload, body.userAnswer, body.evaluation, [
      ...body.history,
      { role: 'user', content: body.message },
    ])
    await streamChat(msgs, { useReasoner: body.useReasoner }, onDelta, signal)
  },

  async getOverview(): Promise<StatsOverview> {
    const [items, logs] = await Promise.all([listItems(), listReviewLogs()])
    const now = new Date()
    const nowMs = now.getTime()
    const todayKey = localDateKey(now)

    let dueToday = 0
    let newTotal = 0
    let relearningCount = 0
    for (const it of items) {
      const ms = it.memoryState
      if (!ms || ms.state === 'New') newTotal++
      else {
        if (ms.state === 'Relearning') relearningCount++
        if (new Date(ms.dueAt).getTime() <= nowMs) dueToday++
      }
    }

    const dayCounts = new Map<string, number>()
    for (const log of logs) {
      const k = localDateKey(new Date(log.reviewedAt))
      dayCounts.set(k, (dayCounts.get(k) ?? 0) + 1)
    }
    const completedToday = dayCounts.get(todayKey) ?? 0

    let streakDays = 0
    for (let offset = 0; offset < 365; offset++) {
      const d = new Date(now)
      d.setDate(now.getDate() - offset)
      if ((dayCounts.get(localDateKey(d)) ?? 0) > 0) streakDays++
      else if (offset > 0) break
    }

    const heatmap: { date: string; count: number }[] = []
    for (let i = 89; i >= 0; i--) {
      const d = new Date(now)
      d.setDate(now.getDate() - i)
      const k = localDateKey(d)
      heatmap.push({ date: k, count: dayCounts.get(k) ?? 0 })
    }

    const mistakes = await localBackend.getMistakes()
    const tagMap = new Map<string, number>()
    for (const m of mistakes) {
      for (const tag of m.tags) {
        tagMap.set(tag, (tagMap.get(tag) ?? 0) + 1)
      }
    }
    const weakTags = Array.from(tagMap.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)

    return {
      dueToday,
      newTotal,
      relearningCount,
      totalItems: items.length,
      completedToday,
      streakDays,
      heatmap,
      weakTags,
    }
  },

  async getMistakes(tag?: string): Promise<MistakeItem[]> {
    const [decks, items, logs] = await Promise.all([listDecks(), listItems(), listReviewLogs()])
    const deckMap = new Map(decks.map((d) => [d.id, d.name]))
    const logsByItem = new Map<string, typeof logs>()
    for (const log of logs) {
      const list = logsByItem.get(log.itemId) ?? []
      list.push(log)
      logsByItem.set(log.itemId, list)
    }

    const results: MistakeItem[] = []
    for (const it of items) {
      const itemLogs = (logsByItem.get(it.id) ?? [])
        .slice()
        .sort((a, b) => b.reviewedAt.localeCompare(a.reviewedAt))
      const ms = it.memoryState
      const status = evaluateMistakeStatus(ms?.state ?? 'New', ms?.lapses ?? 0, itemLogs)
      if (!status.isActiveMistake) continue
      if (tag && !it.tags.some((t) => t.toLowerCase() === tag.trim().toLowerCase())) continue

      const latestLog = itemLogs[0]

      results.push({
        itemId: it.id,
        deckId: it.deckId,
        deckName: deckMap.get(it.deckId) ?? '默认卡组',
        moduleType: it.moduleType,
        title: it.title,
        tags: it.tags,
        state: ms?.state ?? 'New',
        lapses: ms?.lapses ?? 0,
        reps: ms?.reps ?? 0,
        consecutiveCorrect: status.consecutiveMasteryCount,
        requiredConsecutiveCorrect: status.requiredConsecutiveMasteries,
        lastRating: status.lastRating,
        lastScore: status.lastScore,
        lastReviewedAt: status.lastReviewedAt,
        payload: it.payload,
        lastUserAnswer: latestLog?.userAnswer?.trim() ? latestLog.userAnswer.trim() : null,
        lastMissedPoints: latestLog?.missedPoints ?? [],
      })
    }

    return results.sort(
      (a, b) =>
        a.consecutiveCorrect - b.consecutiveCorrect ||
        b.lapses - a.lapses ||
        (a.lastScore ?? 1) - (b.lastScore ?? 1)
    )
  },

  async exportBackup(format: 'json' | 'markdown') {
    const [decks, items, logs] = await Promise.all([listDecks(), listItems(), listReviewLogs()])
    const dateStamp = localDateKey(new Date()).replace(/-/g, '')
    if (format === 'markdown') {
      const lines = ['# D老师学习助手 — 本地知识库导出', `> 导出时间：${new Date().toLocaleString('zh-CN')}`, '']
      for (const deck of decks) {
        lines.push(`## ${deck.name} (${deck.moduleType})`)
        if (deck.description) lines.push(`> ${deck.description}`)
        lines.push('')
        for (const it of items.filter((i) => i.deckId === deck.id)) {
          lines.push(`### ${it.title}`)
          lines.push(`- 状态：${it.memoryState?.state ?? 'New'} | 复习：${it.memoryState?.reps ?? 0} | 遗忘：${it.memoryState?.lapses ?? 0}`)
          lines.push('```json')
          lines.push(JSON.stringify(it.payload, null, 2))
          lines.push('```', '')
        }
      }
      return {
        filename: `d_teacher_local_backup_${dateStamp}.md`,
        mimeType: 'text/markdown; charset=utf-8',
        content: lines.join('\n'),
      }
    }

    const studyPlan = await localBackend.getStudyPlan()
    return {
      filename: `d_teacher_local_backup_${dateStamp}.json`,
      mimeType: 'application/json; charset=utf-8',
      content: JSON.stringify(
        { exportedAt: new Date().toISOString(), decks, items, studyPlan, recentReviewLogs: logs.slice(0, 1000) },
        null,
        2
      ),
    }
  },
}
