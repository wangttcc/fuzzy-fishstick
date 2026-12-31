import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api } from '../api/client'
import { getRuntimeScopeKey, subscribeRuntimeConfig } from '../api/runtimeConfig'
import type { StudyPlanConfig } from '../types'
import {
  STUDY_PLAN_UPDATED_EVENT,
  getDateKeyWithOffset,
  getDayPlanSummary,
  getLocalDateKey,
  parseTimeToMinutes,
  playReminderChime,
  type DayPlanTaskItem,
  type TodayPlanSummary,
} from '../utils/studyPlan'
import { useCompanion } from './CompanionContext'

export interface ReminderToast {
  id: string
  kind: 'task' | 'summary' | 'test'
  title: string
  message: string
  task?: DayPlanTaskItem
  createdAt: number
}

interface ReminderStateStorage {
  firedKeys: string[]
  snoozeUntilMs: Record<string, number>
}

function getReminderStorageKey(dateKey: string): string {
  return `dteacher_reminder_state:${getRuntimeScopeKey()}:${dateKey}`
}

function readReminderState(dateKey: string): ReminderStateStorage {
  try {
    const raw = localStorage.getItem(getReminderStorageKey(dateKey))
    if (!raw) return { firedKeys: [], snoozeUntilMs: {} }
    const parsed = JSON.parse(raw) as Partial<ReminderStateStorage>
    return {
      firedKeys: Array.isArray(parsed.firedKeys)
        ? parsed.firedKeys.filter((x): x is string => typeof x === 'string')
        : [],
      snoozeUntilMs:
        parsed.snoozeUntilMs && typeof parsed.snoozeUntilMs === 'object' ? parsed.snoozeUntilMs : {},
    }
  } catch {
    return { firedKeys: [], snoozeUntilMs: {} }
  }
}

function writeReminderState(dateKey: string, state: ReminderStateStorage): void {
  try {
    localStorage.setItem(getReminderStorageKey(dateKey), JSON.stringify(state))
  } catch {
    // ignore
  }
}

function sendBrowserNotification(title: string, body: string): void {
  try {
    if (typeof Notification === 'undefined') return
    if (Notification.permission === 'granted') {
      new Notification(title, { body })
    } else if (Notification.permission === 'default') {
      void Notification.requestPermission().then((perm) => {
        if (perm === 'granted') {
          new Notification(title, { body })
        }
      })
    }
  } catch {
    // ignore
  }
}

interface ReminderContextValue {
  plan: StudyPlanConfig | null
  todaySummary: TodayPlanSummary | null
  tomorrowSummary: TodayPlanSummary | null
  unfinishedCount: number
  overdueCount: number
  activeToast: ReminderToast | null
  drawerOpen: boolean
  openDrawer: () => void
  closeDrawer: () => void
  dismissToast: () => void
  snoozeToast: (minutes?: number) => void
  triggerTestReminder: () => void
  refreshPlan: () => Promise<StudyPlanConfig | null>
  toggleTask: (date: string, taskId: string, completed: boolean) => Promise<void>
}

const ReminderContext = createContext<ReminderContextValue | null>(null)

export function ReminderProvider({ children }: { children: ReactNode }) {
  const { triggerNotice } = useCompanion()
  const [plan, setPlan] = useState<StudyPlanConfig | null>(null)
  const [nowTick, setNowTick] = useState(() => new Date())
  const [activeToast, setActiveToast] = useState<ReminderToast | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const scopeRef = useRef(getRuntimeScopeKey())

  const refreshPlan = useCallback(async (): Promise<StudyPlanConfig | null> => {
    try {
      const loaded = await api.getStudyPlan()
      setPlan(loaded)
      return loaded
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    void refreshPlan()
    const onUpdated = () => void refreshPlan()
    window.addEventListener(STUDY_PLAN_UPDATED_EVENT, onUpdated)
    const unsubRt = subscribeRuntimeConfig((cfg) => {
      const nextScope = getRuntimeScopeKey(cfg)
      if (nextScope === scopeRef.current) return
      scopeRef.current = nextScope
      setActiveToast(null)
      void refreshPlan()
    })
    return () => {
      window.removeEventListener(STUDY_PLAN_UPDATED_EVENT, onUpdated)
      unsubRt()
    }
  }, [refreshPlan])

  const todayKey = getLocalDateKey(nowTick)
  const tomorrowKey = getDateKeyWithOffset(1, nowTick)

  const todaySummary = useMemo(
    () => (plan ? getDayPlanSummary(plan, todayKey, nowTick) : null),
    [plan, todayKey, nowTick]
  )
  const tomorrowSummary = useMemo(
    () => (plan ? getDayPlanSummary(plan, tomorrowKey, nowTick) : null),
    [plan, tomorrowKey, nowTick]
  )

  const unfinishedCount = plan?.enabled ? (todaySummary?.unfinishedCount ?? 0) : 0
  const overdueCount = plan?.enabled ? (todaySummary?.overdueCount ?? 0) : 0

  const fireToast = useCallback(
    (toast: ReminderToast, opts?: { sound?: boolean; desktop?: boolean }) => {
      setActiveToast(toast)
      triggerNotice('thinking', `${toast.title}：${toast.message}`)
      if (opts?.sound) playReminderChime()
      if (opts?.desktop) sendBrowserNotification(toast.title, toast.message)
    },
    [triggerNotice]
  )

  // Poll every 30s to update overdue markers and trigger due reminders
  useEffect(() => {
    const checkReminders = () => {
      const now = new Date()
      setNowTick(now)

      if (!plan?.enabled || !plan.reminder?.enabled) return
      const dateStr = getLocalDateKey(now)
      const nowMin = now.getHours() * 60 + now.getMinutes()
      const nowMs = now.getTime()
      const state = readReminderState(dateStr)
      const summary = getDayPlanSummary(plan, dateStr, now)
      const advance = Math.max(0, Math.min(60, plan.reminder.advanceMinutes ?? 0))

      let dirty = false
      // 1. Check specific timed unfinished tasks
      for (const task of summary.tasks) {
        if (task.completed || task.minutesOfDay === null) continue
        const triggerMin = task.minutesOfDay - advance
        if (nowMin < triggerMin) continue

        const key = `task:${task.id}`
        const snoozeUntil = state.snoozeUntilMs[key]
        const alreadyFired = state.firedKeys.includes(key)
        if (snoozeUntil && nowMs < snoozeUntil) continue
        if (alreadyFired && !snoozeUntil) continue

        state.firedKeys = Array.from(new Set([...state.firedKeys, key]))
        delete state.snoozeUntilMs[key]
        dirty = true

        const timeText = task.timeSlot ? `（计划 ${task.timeSlot}）` : ''
        fireToast(
          {
            id: key,
            kind: 'task',
            title: nowMin >= task.minutesOfDay ? '学习任务提醒' : '即将开始学习',
            message: `${task.title}${timeText} 尚未完成，去专注一下吧！`,
            task,
            createdAt: nowMs,
          },
          {
            sound: plan.reminder.enableSound,
            desktop: plan.reminder.enableDesktopNotification,
          }
        )
        break
      }

      // 2. Check daily unfinished summary time if no task toast fired
      if (!dirty && summary.unfinishedCount > 0 && plan.reminder.dailySummaryTime) {
        const sumMin = parseTimeToMinutes(plan.reminder.dailySummaryTime)
        if (sumMin !== null && nowMin >= sumMin) {
          const sumKey = 'summary'
          const snoozeUntil = state.snoozeUntilMs[sumKey]
          const alreadyFired = state.firedKeys.includes(sumKey)
          if ((!alreadyFired || (snoozeUntil && nowMs >= snoozeUntil)) && (!snoozeUntil || nowMs >= snoozeUntil)) {
            state.firedKeys = Array.from(new Set([...state.firedKeys, sumKey]))
            delete state.snoozeUntilMs[sumKey]
            dirty = true

            const names = summary.tasks
              .filter((t) => !t.completed)
              .slice(0, 3)
              .map((t) => t.title)
              .join('、')
            fireToast(
              {
                id: sumKey,
                kind: 'summary',
                title: '今日未学汇总提醒',
                message: `还有 ${summary.unfinishedCount} 项未完成：${names}${summary.unfinishedCount > 3 ? '等' : ''}，也可以顺手规划明天。`,
                createdAt: nowMs,
              },
              {
                sound: plan.reminder.enableSound,
                desktop: plan.reminder.enableDesktopNotification,
              }
            )
          }
        }
      }

      if (dirty) {
        writeReminderState(dateStr, state)
      }
    }

    checkReminders()
    const timer = window.setInterval(checkReminders, 30_000)
    return () => window.clearInterval(timer)
  }, [plan, fireToast])

  const dismissToast = useCallback(() => {
    setActiveToast(null)
  }, [])

  const snoozeToast = useCallback(
    (minutes = 10) => {
      if (!activeToast) return
      if (activeToast.kind !== 'test') {
        const dateStr = getLocalDateKey(new Date())
        const state = readReminderState(dateStr)
        state.snoozeUntilMs[activeToast.id] = Date.now() + minutes * 60_000
        writeReminderState(dateStr, state)
      }
      setActiveToast(null)
    },
    [activeToast]
  )

  const triggerTestReminder = useCallback(() => {
    const firstUnfinished = todaySummary?.tasks.find((t) => !t.completed)
    fireToast(
      {
        id: `test:${Date.now()}`,
        kind: 'test',
        title: '日程提醒测试',
        message: firstUnfinished
          ? `提醒功能正常！当前待学：${firstUnfinished.title}`
          : '提醒功能正常！到点后会在这里和桌面通知提醒你。',
        task: firstUnfinished,
        createdAt: Date.now(),
      },
      {
        sound: plan?.reminder?.enableSound ?? true,
        desktop: plan?.reminder?.enableDesktopNotification ?? true,
      }
    )
  }, [todaySummary, plan, fireToast])

  const toggleTask = useCallback(async (date: string, taskId: string, completed: boolean) => {
    const updated = await api.toggleStudyPlanTask({ date, taskId, completed })
    setPlan(updated)
    window.dispatchEvent(new Event(STUDY_PLAN_UPDATED_EVENT))
  }, [])

  return (
    <ReminderContext.Provider
      value={{
        plan,
        todaySummary,
        tomorrowSummary,
        unfinishedCount,
        overdueCount,
        activeToast,
        drawerOpen,
        openDrawer: () => {
          void refreshPlan()
          setDrawerOpen(true)
        },
        closeDrawer: () => setDrawerOpen(false),
        dismissToast,
        snoozeToast,
        triggerTestReminder,
        refreshPlan,
        toggleTask,
      }}
    >
      {children}
    </ReminderContext.Provider>
  )
}

export function useReminder() {
  const ctx = useContext(ReminderContext)
  if (!ctx) throw new Error('useReminder must be used inside ReminderProvider')
  return ctx
}
