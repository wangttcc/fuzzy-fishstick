import type { DeckSummary, StudyPlanConfig, StudyPlanMode, StudyScheduleDay, StudyScheduleTask } from '../types'

export const DAY_LABELS: Record<number, string> = {
  1: '周一',
  2: '周二',
  3: '周三',
  4: '周四',
  5: '周五',
  6: '周六',
  7: '周日',
}

export const PLAN_MODE_OPTIONS: { value: StudyPlanMode; label: string; desc: string }[] = [
  { value: 'Daily', label: '每日抽查', desc: '按 FSRS 优先级抽查' },
  { value: 'Review', label: '自由复习', desc: '翻卡/挖空零压力速览' },
  { value: 'Cram', label: '突击强化', desc: '按遗忘次数重点突破' },
  { value: 'Interview', label: '模拟面试', desc: '主动问答与连环追问' },
  { value: 'Feynman', label: '费曼讲解', desc: '输出讲解检验真掌握' },
  { value: 'Mistakes', label: '错题巩固', desc: '仅练错题本知识点' },
]

const MODE_CANONICAL: Record<string, StudyPlanMode> = {
  daily: 'Daily',
  review: 'Review',
  cram: 'Cram',
  interview: 'Interview',
  feynman: 'Feynman',
  mistakes: 'Mistakes',
}

export function getModeLabel(mode: string): string {
  const canonical = MODE_CANONICAL[mode.trim().toLowerCase()] ?? 'Daily'
  return PLAN_MODE_OPTIONS.find((o) => o.value === canonical)?.label ?? '每日抽查'
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function getIsoDayOfWeek(date: Date = new Date()): number {
  const d = date.getDay()
  return d === 0 ? 7 : d
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const num = Number(val)
  if (!Number.isFinite(num)) return fallback
  const rounded = Math.round(num)
  if (rounded <= 0 && min > 0) return fallback
  return Math.min(max, Math.max(min, rounded))
}

function parseDateKey(str: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return null
  const [y, m, d] = str.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null
  return dt
}

function makeTaskId(): string {
  return Math.random().toString(36).slice(2, 12)
}

export function createDefaultStudyPlan(now: Date = new Date()): StudyPlanConfig {
  return {
    enabled: false,
    planName: '我的学习计划',
    goalTitle: '',
    targetDate: null,
    dailyTargetCount: 20,
    dailyMinutesTarget: 30,
    weeklySchedule: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
      dayOfWeek,
      isRestDay: false,
      dailyTargetCount: null,
      tasks: [],
    })),
    completedTaskKeys: [],
    updatedAt: now.toISOString(),
  }
}

export function normalizeStudyPlan(
  raw: Partial<StudyPlanConfig> | null | undefined,
  today: Date = new Date()
): StudyPlanConfig {
  if (!raw || typeof raw !== 'object') return createDefaultStudyPlan(today)

  const planName = typeof raw.planName === 'string' && raw.planName.trim() ? raw.planName.trim() : '我的学习计划'
  const goalTitle = typeof raw.goalTitle === 'string' ? raw.goalTitle.trim() : ''

  let targetDate: string | null = null
  if (typeof raw.targetDate === 'string' && raw.targetDate.trim()) {
    const trimmed = raw.targetDate.trim()
    if (parseDateKey(trimmed)) targetDate = trimmed
  }

  const dayMap = new Map<number, StudyScheduleDay>()
  if (Array.isArray(raw.weeklySchedule)) {
    for (const day of raw.weeklySchedule) {
      if (!day || typeof day !== 'object') continue
      const dow = Number(day.dayOfWeek)
      if (!Number.isInteger(dow) || dow < 1 || dow > 7 || dayMap.has(dow)) continue

      const tasks: StudyScheduleTask[] = []
      if (Array.isArray(day.tasks)) {
        for (const t of day.tasks) {
          if (!t || typeof t !== 'object') continue
          const modeKey = typeof t.mode === 'string' ? t.mode.trim().toLowerCase() : 'daily'
          const mode: StudyPlanMode = MODE_CANONICAL[modeKey] ?? 'Daily'
          tasks.push({
            id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : makeTaskId(),
            title: typeof t.title === 'string' && t.title.trim() ? t.title.trim() : '学习任务',
            timeSlot: typeof t.timeSlot === 'string' ? t.timeSlot.trim() : '',
            durationMinutes: clampInt(t.durationMinutes, 20, 5, 240),
            deckId: typeof t.deckId === 'string' && t.deckId.trim() ? t.deckId.trim() : null,
            mode,
            targetCount: clampInt(t.targetCount, 10, 1, 200),
            note: typeof t.note === 'string' ? t.note.trim() : '',
          })
        }
      }

      const dayTarget =
        day.dailyTargetCount === null || day.dailyTargetCount === undefined
          ? null
          : clampInt(day.dailyTargetCount, 20, 1, 500)

      dayMap.set(dow, {
        dayOfWeek: dow,
        isRestDay: Boolean(day.isRestDay),
        dailyTargetCount: dayTarget,
        tasks,
      })
    }
  }

  const weeklySchedule: StudyScheduleDay[] = [1, 2, 3, 4, 5, 6, 7].map(
    (d) =>
      dayMap.get(d) ?? {
        dayOfWeek: d,
        isRestDay: false,
        dailyTargetCount: null,
        tasks: [],
      }
  )

  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const cutoffMs = todayMidnight.getTime() - 90 * 86_400_000
  const seen = new Set<string>()
  const completedTaskKeys: string[] = []
  if (Array.isArray(raw.completedTaskKeys)) {
    for (const k of raw.completedTaskKeys) {
      if (typeof k !== 'string') continue
      const key = k.trim()
      const idx = key.indexOf(':')
      if (idx <= 0 || idx === key.length - 1) continue
      const dt = parseDateKey(key.slice(0, idx))
      if (!dt || dt.getTime() < cutoffMs) continue
      if (!seen.has(key)) {
        seen.add(key)
        completedTaskKeys.push(key)
      }
    }
  }

  return {
    enabled: Boolean(raw.enabled),
    planName,
    goalTitle,
    targetDate,
    dailyTargetCount: clampInt(raw.dailyTargetCount, 20, 1, 500),
    dailyMinutesTarget: clampInt(raw.dailyMinutesTarget, 30, 5, 600),
    weeklySchedule,
    completedTaskKeys,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : today.toISOString(),
  }
}

export function toggleTaskInPlan(
  plan: StudyPlanConfig,
  dateStr: string,
  taskId: string,
  completed: boolean,
  today: Date = new Date()
): StudyPlanConfig {
  if (!parseDateKey(dateStr)) throw new Error('日期格式必须为 YYYY-MM-DD')
  if (!taskId.trim()) throw new Error('任务 ID 不能为空')
  const key = `${dateStr}:${taskId.trim()}`
  const nextKeys = completed
    ? Array.from(new Set([...plan.completedTaskKeys, key]))
    : plan.completedTaskKeys.filter((k) => k !== key)
  return normalizeStudyPlan({ ...plan, completedTaskKeys: nextKeys, updatedAt: today.toISOString() }, today)
}

export interface TodayPlanTaskItem extends StudyScheduleTask {
  completed: boolean
}

export interface TodayPlanSummary {
  date: string
  dayOfWeek: number
  dayLabel: string
  isRestDay: boolean
  effectiveTargetCount: number
  countdownDays: number | null
  tasks: TodayPlanTaskItem[]
  totalTasksCount: number
  completedTasksCount: number
}

export function getTodayPlanSummary(plan: StudyPlanConfig, today: Date = new Date()): TodayPlanSummary {
  const date = getLocalDateKey(today)
  const dayOfWeek = getIsoDayOfWeek(today)
  const todayDay = plan.weeklySchedule.find((d) => d.dayOfWeek === dayOfWeek) ?? {
    dayOfWeek,
    isRestDay: false,
    dailyTargetCount: null,
    tasks: [],
  }
  const effectiveTargetCount = todayDay.isRestDay ? 0 : (todayDay.dailyTargetCount ?? plan.dailyTargetCount)

  let countdownDays: number | null = null
  if (plan.targetDate) {
    const targetDt = parseDateKey(plan.targetDate)
    if (targetDt) {
      const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate())
      countdownDays = Math.round((targetDt.getTime() - todayMidnight.getTime()) / 86_400_000)
    }
  }

  const completedSet = new Set(plan.completedTaskKeys)
  const tasks: TodayPlanTaskItem[] = [...todayDay.tasks]
    .sort((a, b) => (a.timeSlot || '99:99').localeCompare(b.timeSlot || '99:99'))
    .map((t) => ({
      ...t,
      completed: completedSet.has(`${date}:${t.id}`),
    }))

  return {
    date,
    dayOfWeek,
    dayLabel: DAY_LABELS[dayOfWeek] ?? '今日',
    isRestDay: todayDay.isRestDay,
    effectiveTargetCount,
    countdownDays,
    tasks,
    totalTasksCount: tasks.length,
    completedTasksCount: tasks.filter((t) => t.completed).length,
  }
}

export function buildTemplatePlan(
  templateId: 'weekday-focus' | 'balanced-daily' | 'clear',
  decks: DeckSummary[],
  existing: StudyPlanConfig
): StudyPlanConfig {
  const now = new Date()
  if (templateId === 'clear') {
    return normalizeStudyPlan(
      {
        ...existing,
        weeklySchedule: [1, 2, 3, 4, 5, 6, 7].map((d) => ({
          dayOfWeek: d,
          isRestDay: false,
          dailyTargetCount: null,
          tasks: [],
        })),
        updatedAt: now.toISOString(),
      },
      now
    )
  }

  const mkTask = (
    title: string,
    timeSlot: string,
    durationMinutes: number,
    deckId: string | null,
    mode: StudyPlanMode,
    targetCount: number,
    note = ''
  ): StudyScheduleTask => ({
    id: makeTaskId(),
    title,
    timeSlot,
    durationMinutes,
    deckId,
    mode,
    targetCount,
    note,
  })

  if (templateId === 'weekday-focus') {
    const weeklySchedule: StudyScheduleDay[] = [1, 2, 3, 4, 5, 6, 7].map((d) => {
      if (d === 7) {
        return { dayOfWeek: 7, isRestDay: true, dailyTargetCount: null, tasks: [] }
      }
      if (d === 6) {
        return {
          dayOfWeek: 6,
          isRestDay: false,
          dailyTargetCount: Math.max(10, Math.round(existing.dailyTargetCount * 0.8)),
          tasks: [
            mkTask('周末错题清零', '10:00', 25, null, 'Mistakes', 15, '集中攻克本周薄弱点'),
            mkTask('综合模拟面试', '15:00', 25, null, 'Interview', 5, '检验输出表达'),
          ],
        }
      }
      const deck = decks.length > 0 ? decks[(d - 1) % decks.length] : null
      const tasks: StudyScheduleTask[] = [
        mkTask(
          deck ? `${deck.name} · 每日抽查` : '每日主科抽查',
          '09:00',
          20,
          deck?.id ?? null,
          'Daily',
          Math.max(5, Math.min(20, existing.dailyTargetCount)),
          deck ? '按 FSRS 到期优先级推进' : ''
        ),
        mkTask('晚间自由复习', '20:30', 15, null, 'Review', 10, '快速过一遍易忘点'),
      ]
      return { dayOfWeek: d, isRestDay: false, dailyTargetCount: null, tasks }
    })

    return normalizeStudyPlan(
      {
        ...existing,
        enabled: true,
        planName: existing.planName || '工作日强化计划',
        weeklySchedule,
        updatedAt: now.toISOString(),
      },
      now
    )
  }

  // balanced-daily
  const weeklySchedule: StudyScheduleDay[] = [1, 2, 3, 4, 5, 6, 7].map((d) => {
    const first = decks[0] ?? null
    const second = decks.length > 1 ? decks[d % decks.length] : null
    const tasks: StudyScheduleTask[] = [
      mkTask(
        first ? `${first.name} · 日常复习` : '晨间自由复习',
        '08:30',
        15,
        first?.id ?? null,
        'Review',
        10
      ),
      mkTask(
        second ? `${second.name} · 主动抽查` : '每日综合抽查',
        '19:30',
        20,
        second?.id ?? null,
        'Daily',
        10
      ),
    ]
    return { dayOfWeek: d, isRestDay: false, dailyTargetCount: null, tasks }
  })

  return normalizeStudyPlan(
    {
      ...existing,
      enabled: true,
      planName: existing.planName || '每日均衡计划',
      weeklySchedule,
      updatedAt: now.toISOString(),
    },
    now
  )
}
