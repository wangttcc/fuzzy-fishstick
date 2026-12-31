import type { AgentClientAction, AgentStreamEvent, ChatMessage } from '../types'
import { completeWithTools, type LocalToolDefinition } from './directAi'
import { localBackend } from './localBackend'

const MAX_STEPS = 5

const SYSTEM_PROMPT = `你是「D老师学习助教」，内置于 D老师学习助手中的学习规划与诊断 Agent。
1. 涉及用户的复习进度、卡组、知识点、错题、薄弱点时，必须先调用工具查询真实数据，严禁凭空编造。
2. 当用户希望开始复习或抽查，调用 start_study_or_review 工具生成可直接点击的行动卡。
3. 严禁在回复中输出 sessionId、deckId、itemId 等任何内部 ID 字符串，也不要复述原始 JSON。
4. 调用 start_study_or_review 后，界面会自动在下方渲染可点击按钮，不要再手写“👉 开始 XX 抽查”这类重复文案，只需简短提示“点击下方按钮即可开始”。
5. 输出简洁直给、易于扫读：优先用短句和 3~5 条精炼要点，仅在确有数据对比需要时使用简短表格。`

interface LocalTool {
  def: LocalToolDefinition
  displayName: string
  execute: (args: Record<string, any>) => Promise<{ outputJson: string; action?: AgentClientAction }>
}

function parseSafeLimit(raw: any, fallback = 10, max = 20): number {
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return Math.min(max, Math.max(1, Math.floor(n)))
}

const tools: LocalTool[] = [
  {
    displayName: '查询学习概览',
    def: {
      name: 'get_study_overview',
      description: '查询今日待复习数、新卡总数、今日已完成、连续打卡、各卡组统计及薄弱标签。',
      parameters: { type: 'object', properties: {} },
    },
    execute: async () => {
      const [overview, decks, mistakes] = await Promise.all([
        localBackend.getOverview(),
        localBackend.getDecks(),
        localBackend.getMistakes(),
      ])
      return {
        outputJson: JSON.stringify({
          dueToday: overview.dueToday,
          newTotal: overview.newTotal,
          relearningCount: overview.relearningCount,
          activeMistakeCount: mistakes.length,
          totalItems: overview.totalItems,
          completedToday: overview.completedToday,
          streakDays: overview.streakDays,
          weakTags: overview.weakTags.slice(0, 8),
          decks: decks.map((d) => ({
            id: d.id,
            name: d.name,
            moduleType: d.moduleType,
            total: d.totalCount,
            due: d.dueCount,
            newCount: d.newCount,
          })),
        }),
      }
    },
  },
  {
    displayName: '查询错题本',
    def: {
      name: 'get_mistakes',
      description: '查询当前活跃的错题列表（含遗忘次数、上次得分、上次遗漏要点）。',
      parameters: {
        type: 'object',
        properties: {
          tag: { type: 'string', description: '可选，按标签筛选' },
          limit: { type: 'integer', description: '默认 10，最大 20' },
        },
      },
    },
    execute: async (args) => {
      const limit = parseSafeLimit(args.limit, 10, 20)
      const list = await localBackend.getMistakes(args.tag || undefined)
      const sliced = list.slice(0, limit).map((m) => ({
        itemId: m.itemId,
        title: m.title,
        deckId: m.deckId,
        deckName: m.deckName,
        lapses: m.lapses,
        consecutiveCorrect: m.consecutiveCorrect,
        required: m.requiredConsecutiveCorrect,
        lastScore: m.lastScore,
        lastMissedPoints: m.lastMissedPoints ?? [],
        tags: m.tags,
      }))
      return { outputJson: JSON.stringify({ totalReturned: sliced.length, mistakes: sliced }) }
    },
  },
  {
    displayName: '搜索知识题库',
    def: {
      name: 'search_items',
      description: '按关键词、卡组 ID 或状态搜索知识点。',
      parameters: {
        type: 'object',
        properties: {
          keyword: { type: 'string' },
          deckId: { type: 'string' },
          state: { type: 'string' },
          limit: { type: 'integer' },
        },
      },
    },
    execute: async (args) => {
      const limit = parseSafeLimit(args.limit, 10, 20)
      const [res, decks] = await Promise.all([
        localBackend.getItems({
          deckId: args.deckId || undefined,
          keyword: args.keyword || undefined,
          pageSize: 10000,
        }),
        localBackend.getDecks(),
      ])
      const deckNameById = new Map(decks.map((d) => [d.id, d.name]))
      const filtered = res.items
        .filter((i) => !args.state || (i.memoryState?.state ?? 'New').toLowerCase() === String(args.state).toLowerCase())
        .sort((a, b) => {
          const lapseDiff = (b.memoryState?.lapses ?? 0) - (a.memoryState?.lapses ?? 0)
          if (lapseDiff !== 0) return lapseDiff
          const aDue = new Date(a.memoryState?.dueAt ?? a.createdAt).getTime()
          const bDue = new Date(b.memoryState?.dueAt ?? b.createdAt).getTime()
          return aDue - bDue
        })
        .slice(0, limit)
        .map((i) => ({
          id: i.id,
          title: i.title,
          deckId: i.deckId,
          deckName: deckNameById.get(i.deckId) ?? '',
          moduleType: i.moduleType,
          state: i.memoryState?.state ?? 'New',
          lapses: i.memoryState?.lapses ?? 0,
          tags: i.tags,
        }))
      return { outputJson: JSON.stringify({ totalReturned: filtered.length, items: filtered }) }
    },
  },
  {
    displayName: '生成学习任务',
    def: {
      name: 'start_study_or_review',
      description: '为用户创建可直接点击跳转的「抽查会话」或「自由复习入口」行动卡。',
      parameters: {
        type: 'object',
        properties: {
          actionType: { type: 'string', enum: ['quiz', 'review'] },
          label: { type: 'string' },
          deckId: { type: 'string' },
          itemIds: { type: 'array', items: { type: 'string' } },
          mode: { type: 'string', enum: ['Daily', 'Cram', 'Interview', 'Feynman'] },
          mistakesOnly: { type: 'boolean' },
          limit: { type: 'integer' },
        },
        required: ['actionType'],
      },
    },
    execute: async (args) => {
      const actionType = args.actionType === 'review' ? 'review' : 'quiz'
      const mistakesOnly = Boolean(args.mistakesOnly)
      if (actionType === 'review') {
        const params: string[] = []
        if (mistakesOnly) params.push('mistakesOnly=1')
        else if (args.deckId) params.push(`deckId=${encodeURIComponent(String(args.deckId))}`)
        const path = params.length > 0 ? `/review?${params.join('&')}` : '/review'
        const label = args.label || (mistakesOnly ? '去速览错题' : '进入自由复习')
        return {
          outputJson: JSON.stringify({ ok: true, actionType: 'review', targetPath: path }),
          action: { type: 'navigate', label, targetPath: path, summary: mistakesOnly ? '错题速览' : '自由复习' },
        }
      }
      const limit = parseSafeLimit(args.limit, 10, 30)
      const sess = await localBackend.createSession({
        mode: args.mode || 'Daily',
        deckId: args.deckId || undefined,
        itemIds: Array.isArray(args.itemIds) ? args.itemIds : undefined,
        mistakesOnly,
        limit,
        updateFsrs: true,
      })
      const path = `/study/${sess.id}`
      const label = args.label || `开始 ${sess.totalCount} 题抽查`
      return {
        outputJson: JSON.stringify({ ok: true, actionType: 'quiz', sessionId: sess.id, count: sess.totalCount }),
        action: { type: 'navigate', label, targetPath: path, summary: `共 ${sess.totalCount} 题` },
      }
    },
  },
]

const toolMap = new Map(tools.map((t) => [t.def.name, t]))

export async function runLocalAgentChat(
  body: { history: ChatMessage[]; message: string },
  onEvent: (ev: AgentStreamEvent) => void,
  signal?: AbortSignal
): Promise<void> {
  if (!body.message.trim()) {
    onEvent({ type: 'error', error: '请输入你的问题。' })
    return
  }
  const messages: Record<string, any>[] = [{ role: 'system', content: SYSTEM_PROMPT }]
  for (const m of body.history.slice(-10)) {
    if ((m.role === 'user' || m.role === 'assistant') && m.content.trim()) {
      messages.push({ role: m.role, content: m.content })
    }
  }
  messages.push({ role: 'user', content: body.message.trim() })

  const defs = tools.map((t) => t.def)
  const seen = new Set<string>()

  for (let step = 0; step < MAX_STEPS; step++) {
    if (signal?.aborted) return
    const turn = await completeWithTools(messages, defs, signal)
    if (signal?.aborted) return
    if (!turn.success) {
      onEvent({ type: 'error', error: turn.errorMessage ?? 'Agent 调用失败' })
      return
    }
    if (turn.toolCalls.length === 0) {
      if (turn.content) onEvent({ type: 'delta', text: turn.content })
      onEvent({ type: 'done' })
      return
    }

    messages.push({
      role: 'assistant',
      content: turn.content,
      tool_calls: turn.toolCalls.map((tc) => ({
        id: tc.id,
        type: 'function',
        function: { name: tc.name, arguments: tc.argumentsJson || '{}' },
      })),
    })

    for (const tc of turn.toolCalls) {
      if (signal?.aborted) return
      const tool = toolMap.get(tc.name)
      const normArgs = (tc.argumentsJson || '{}').trim()
      const sig = `${tc.name.toLowerCase()}::${normArgs}`
      onEvent({
        type: 'tool_call',
        toolName: tc.name,
        toolLabel: tool?.displayName ?? tc.name,
        argumentsJson: normArgs,
      })

      let outputJson = ''
      let action: AgentClientAction | undefined
      if (!tool) {
        outputJson = JSON.stringify({ error: `未找到工具: ${tc.name}` })
      } else if (seen.has(sig)) {
        outputJson = JSON.stringify({ warning: '本轮已使用相同参数调用过该工具，请直接回复用户。' })
      } else {
        seen.add(sig)
        try {
          const parsed = JSON.parse(normArgs || '{}')
          const res = await tool.execute(parsed)
          outputJson = res.outputJson
          action = res.action
        } catch (e: any) {
          outputJson = JSON.stringify({ error: e?.message ?? '工具执行失败' })
        }
      }

      onEvent({
        type: 'tool_result',
        toolName: tc.name,
        toolLabel: tool?.displayName ?? tc.name,
        resultJson: outputJson,
      })
      if (action) onEvent({ type: 'action', action })
      messages.push({ role: 'tool', tool_call_id: tc.id, name: tc.name, content: outputJson })
    }
  }

  if (signal?.aborted) return
  messages.push({ role: 'system', content: '工具调用已达上限，请直接总结回复用户。' })
  const finalTurn = await completeWithTools(messages, [], signal)
  if (signal?.aborted) return
  if (finalTurn.success) {
    if (finalTurn.content) onEvent({ type: 'delta', text: finalTurn.content })
    onEvent({ type: 'done' })
  } else {
    onEvent({ type: 'error', error: finalTurn.errorMessage ?? 'Agent 总结失败' })
  }
}
