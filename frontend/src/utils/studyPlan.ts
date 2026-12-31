import type {
  DeckSummary,
  StudyDatePlan,
  StudyPlanConfig,
  StudyPlanMode,
  StudyReminderSettings,
  StudyScheduleDay,
  StudyScheduleTask,
} from '../types'

export const DAY_LABELS: Record<number, string> = {
  1: '周一',
  2: '周二',
  3: '周三',
  4: '周四',
  5: '周五',
  6: '周六',
  7: '周日',
}

export const DEFAULT_REMINDER_SETTINGS: StudyReminderSettings = {
  enabled: true,
  dailySummaryTime: '21:00',
  advanceMinutes: 0,
  enableSound: true,
  enableDesktopNotification: true,
}

export const STUDY_PLAN_UPDATED_EVENT = 'dteacher-study-plan-updated'

export function notifyStudyPlanUpdated(): void {
  try {
    window.dispatchEvent(new Event(STUDY_PLAN_UPDATED_EVENT))
  } catch {
    // ignore
  }
}

export function playReminderChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    const notes = [587.33, 880] // D5 -> A5 gentle chime
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + i * 0.16)
      gain.gain.setValueAtTime(0.001, now + i * 0.16)
      gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.16 + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.28)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + i * 0.16)
      osc.stop(now + i * 0.16 + 0.3)
    })
    window.setTimeout(() => {
      void ctx.close().catch(() => {})
    }, 800)
  } catch {
    // ignore autoplay/audio errors
  }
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

export function getDateKeyWithOffset(daysOffset: number, baseDate: Date = new Date()): string {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + daysOffset)
  return getLocalDateKey(d)
}

export function getIsoDayOfWeek(date: Date = new Date()): number {
  const d = date.getDay()
  return d === 0 ? 7 : d
}

export function parseTimeToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr) return null
  const m = /^(\d{2}):(\d{2})$/.exec(timeStr.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h < 0 || h > 23 || min < 0 || min > 59) return null
  return h * 60 + min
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

function normalizeTask(t: Partial<StudyScheduleTask>): StudyScheduleTask {
  const modeKey = typeof t.mode === 'string' ? t.mode.trim().toLowerCase() : 'daily'
  const mode: StudyPlanMode = MODE_CANONICAL[modeKey] ?? 'Daily'
  return {
    id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : makeTaskId(),
    title: typeof t.title === 'string' && t.title.trim() ? t.title.trim() : '学习任务',
    timeSlot: typeof t.timeSlot === 'string' ? t.timeSlot.trim() : '',
    durationMinutes: clampInt(t.durationMinutes, 20, 5, 240),
    deckId: typeof t.deckId === 'string' && t.deckId.trim() ? t.deckId.trim() : null,
    mode,
    targetCount: clampInt(t.targetCount, 10, 1, 200),
    note: typeof t.note === 'string' ? t.note.trim() : '',
  }
}

function normalizeReminder(raw: Partial<StudyReminderSettings> | null | undefined): StudyReminderSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_REMINDER_SETTINGS }
  const timeVal =
    typeof raw.dailySummaryTime === 'string' && parseTimeToMinutes(raw.dailySummaryTime) !== null
      ? raw.dailySummaryTime.trim()
      : typeof raw.dailySummaryTime === 'string' && raw.dailySummaryTime.trim() === ''
      ? ''
      : DEFAULT_REMINDER_SETTINGS.dailySummaryTime

  const adv = Number(raw.advanceMinutes)
  const advanceMinutes = Number.isFinite(adv) ? Math.min(60, Math.max(0, Math.round(adv))) : 0

  return {
    enabled: raw.enabled !== false,
    dailySummaryTime: timeVal,
    advanceMinutes,
    enableSound: raw.enableSound !== false,
    enableDesktopNotification: raw.enableDesktopNotification !== false,
  }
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
    reminder: { ...DEFAULT_REMINDER_SETTINGS },
    datePlans: [],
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

      const tasks: StudyScheduleTask[] = Array.isArray(day.tasks)
        ? day.tasks.filter((t) => t && typeof t === 'object').map((t) => normalizeTask(t))
        : []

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

  const minDateMs = todayMidnight.getTime() - 7 * 86_400_000
  const maxDateMs = todayMidnight.getTime() + 365 * 86_400_000
  const datePlanMap = new Map<string, StudyDatePlan>()
  if (Array.isArray(raw.datePlans)) {
    for (const dp of raw.datePlans) {
      if (!dp || typeof dp !== 'object' || typeof dp.date !== 'string') continue
      const key = dp.date.trim()
      const dt = parseDateKey(key)
      if (!dt || dt.getTime() < minDateMs || dt.getTime() > maxDateMs) continue
      if (datePlanMap.has(key)) continue
      const note = typeof dp.note === 'string' ? dp.note.trim() : ''
      const tasks = Array.isArray(dp.tasks)
        ? dp.tasks.filter((t) => t && typeof t === 'object').map((t) => normalizeTask(t))
        : []
      if (tasks.length === 0 && !note) continue
      datePlanMap.set(key, { date: key, note, tasks })
    }
  }
  const datePlans = Array.from(datePlanMap.values()).sort((a, b) => a.date.localeCompare(b.date))

  return {
    enabled: Boolean(raw.enabled),
    planName,
    goalTitle,
    targetDate,
    dailyTargetCount: clampInt(raw.dailyTargetCount, 20, 1, 500),
    dailyMinutesTarget: clampInt(raw.dailyMinutesTarget, 30, 5, 600),
    weeklySchedule,
    completedTaskKeys,
    reminder: normalizeReminder(raw.reminder),
    datePlans,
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

export function addDateTaskToPlan(
  plan: StudyPlanConfig,
  dateStr: string,
  task: Partial<StudyScheduleTask>,
  today: Date = new Date()
): StudyPlanConfig {
  if (!parseDateKey(dateStr)) throw new Error('日期格式必须为 YYYY-MM-DD')
  const normalizedTask = normalizeTask(task)
  const nextDatePlans = [...(plan.datePlans ?? [])]
  const idx = nextDatePlans.findIndex((dp) => dp.date === dateStr)
  if (idx >= 0) {
    nextDatePlans[idx] = {
      ...nextDatePlans[idx],
      tasks: [...nextDatePlans[idx].tasks, normalizedTask],
    }
  } else {
    nextDatePlans.push({
      date: dateStr,
      note: '',
      tasks: [normalizedTask],
    })
  }
  return normalizeStudyPlan(
    { ...plan, enabled: true, datePlans: nextDatePlans, updatedAt: today.toISOString() },
    today
  )
}

export function removeDateTaskFromPlan(
  plan: StudyPlanConfig,
  dateStr: string,
  taskId: string,
  today: Date = new Date()
): StudyPlanConfig {
  if (!parseDateKey(dateStr)) throw new Error('日期格式必须为 YYYY-MM-DD')
  const tid = taskId.trim()
  const nextDatePlans: StudyDatePlan[] = []
  for (const dp of plan.datePlans ?? []) {
    if (dp.date !== dateStr) {
      nextDatePlans.push(dp)
      continue
    }
    const remaining = dp.tasks.filter((t) => t.id !== tid)
    if (remaining.length > 0 || dp.note) {
      nextDatePlans.push({ ...dp, tasks: remaining })
    }
  }
  const nextKeys = (plan.completedTaskKeys ?? []).filter((k) => k !== `${dateStr}:${tid}`)
  return normalizeStudyPlan(
    { ...plan, datePlans: nextDatePlans, completedTaskKeys: nextKeys, updatedAt: today.toISOString() },
    today
  )
}

export function carryOverUnfinishedInPlan(
  plan: StudyPlanConfig,
  fromDateStr: string,
  toDateStr: string,
  today: Date = new Date()
): { plan: StudyPlanConfig; addedCount: number } {
  const fromDt = parseDateKey(fromDateStr)
  const toDt = parseDateKey(toDateStr)
  if (!fromDt || !toDt) throw new Error('日期格式必须为 YYYY-MM-DD')

  const fromSummary = getDayPlanSummary(plan, fromDateStr, today)
  const unfinished = fromSummary.tasks.filter((t) => !t.completed)
  if (unfinished.length === 0) return { plan: normalizeStudyPlan(plan, today), addedCount: 0 }

  const toSummary = getDayPlanSummary(plan, toDateStr, today)
  const sig = (t: StudyScheduleTask) =>
    `${t.title.trim().toLowerCase()}|${(t.deckId ?? '').trim().toLowerCase()}|${t.mode.trim().toLowerCase()}`
  const existingSigs = new Set(toSummary.tasks.map(sig))

  let current = plan
  let addedCount = 0
  for (const task of unfinished) {
    const s = sig(task)
    if (existingSigs.has(s)) continue
    existingSigs.add(s)
    current = addDateTaskToPlan(
      current,
      toDateStr,
      {
        title: task.title,
        timeSlot: task.timeSlot,
        durationMinutes: task.durationMinutes,
        deckId: task.deckId ?? null,
        mode: task.mode,
        targetCount: task.targetCount,
        note: task.note ? task.note : `顺延自 ${fromDateStr}`,
      },
      today
    )
    addedCount++
  }

  return { plan: current, addedCount }
}

export interface DayPlanTaskItem extends StudyScheduleTask {
  completed: boolean
  source: 'weekly' | 'date'
  minutesOfDay: number | null
  isOverdue: boolean
}

export interface TodayPlanTaskItem extends DayPlanTaskItem {}

export interface TodayPlanSummary {
  date: string
  dayOfWeek: number
  dayLabel: string
  isRestDay: boolean
  effectiveTargetCount: number
  countdownDays: number | null
  tasks: DayPlanTaskItem[]
  totalTasksCount: number
  completedTasksCount: number
  unfinishedCount: number
  overdueCount: number
}

export function getDayPlanSummary(
  plan: StudyPlanConfig,
  targetDateStr: string,
  now: Date = new Date()
): TodayPlanSummary {
  const targetDate = parseDateKey(targetDateStr) ?? now
  const date = getLocalDateKey(targetDate)
  const dayOfWeek = getIsoDayOfWeek(targetDate)
  const weeklyDay = plan.weeklySchedule.find((d) => d.dayOfWeek === dayOfWeek) ?? {
    dayOfWeek,
    isRestDay: false,
    dailyTargetCount: null,
    tasks: [],
  }

  const datePlan = (plan.datePlans ?? []).find((dp) => dp.date === date)
  const mergedRaw: { task: StudyScheduleTask; source: 'weekly' | 'date' }[] = []
  if (!weeklyDay.isRestDay) {
    for (const t of weeklyDay.tasks) {
      mergedRaw.push({ task: t, source: 'weekly' })
    }
  }
  if (datePlan) {
    for (const t of datePlan.tasks) {
      mergedRaw.push({ task: t, source: 'date' })
    }
  }

  const effectiveTargetCount =
    weeklyDay.isRestDay && mergedRaw.length === 0
      ? 0
      : (weeklyDay.dailyTargetCount ?? plan.dailyTargetCount)

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  let countdownDays: number | null = null
  if (plan.targetDate) {
    const targetDt = parseDateKey(plan.targetDate)
    if (targetDt) {
      countdownDays = Math.round((targetDt.getTime() - todayMidnight.getTime()) / 86_400_000)
    }
  }

  const isToday = date === getLocalDateKey(now)
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const completedSet = new Set(plan.completedTaskKeys)

  const tasks: DayPlanTaskItem[] = [...mergedRaw]
    .sort((a, b) => (a.task.timeSlot || '99:99').localeCompare(b.task.timeSlot || '99:99'))
    .map(({ task, source }) => {
      const completed = completedSet.has(`${date}:${task.id}`)
      const minutesOfDay = parseTimeToMinutes(task.timeSlot)
      const isOverdue = isToday && !completed && minutesOfDay !== null && nowMinutes >= minutesOfDay
      return {
        ...task,
        completed,
        source,
        minutesOfDay,
        isOverdue,
      }
    })

  const completedTasksCount = tasks.filter((t) => t.completed).length
  const unfinishedCount = tasks.length - completedTasksCount
  const overdueCount = tasks.filter((t) => t.isOverdue).length

  return {
    date,
    dayOfWeek,
    dayLabel: DAY_LABELS[dayOfWeek] ?? '今日',
    isRestDay: weeklyDay.isRestDay,
    effectiveTargetCount,
    countdownDays,
    tasks,
    totalTasksCount: tasks.length,
    completedTasksCount,
    unfinishedCount,
    overdueCount,
  }
}

export function getTodayPlanSummary(plan: StudyPlanConfig, today: Date = new Date()): TodayPlanSummary {
  return getDayPlanSummary(plan, getLocalDateKey(today), today)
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
