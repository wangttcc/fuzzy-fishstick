import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { getRuntimeScopeKey, subscribeRuntimeConfig } from '../api/runtimeConfig'
import { setAppFullscreen, subscribeFullscreenChange } from '../utils/fullscreen'
import { getTodayPlanSummary } from '../utils/studyPlan'

export type CompanionMood = 'idle' | 'focusing' | 'cheering' | 'thinking' | 'sleeping'

const CHEER_LINES = [
  '太强了！连胜 +{s}！',
  '满分节奏！这题稳稳拿下！',
  '哇哦，记得超牢呢！继续保持！',
  '干得漂亮！海豚都给你鼓掌！',
]

const THINK_LINES = [
  '唔…差一点点，看看要点小贴士吧。',
  '别急，先把关键机制拆开来回忆~',
  '遇到难点啦？推推眼镜一起梳理！',
]

interface CompanionContextValue {
  mood: CompanionMood
  bubbleText: string
  showSpeedlines: boolean
  streak: number
  todayCompleted: number
  dailyGoal: number
  // Pomodoro
  durationMinutes: number
  secondsLeft: number
  isRunning: boolean
  completedPomodoros: number
  isFullscreen: boolean
  setPomodoroMinutes: (minutes: number) => void
  startPomodoro: () => void
  pausePomodoro: () => void
  resetPomodoro: () => void
  enterFullscreen: () => void
  exitFullscreen: () => void
  toggleFullscreen: () => void
  // Triggers
  setTodayCompleted: (count: number) => void
  incrementTodayCompleted: () => void
  setDailyGoal: (goal: number) => void
  triggerCorrect: (customMessage?: string) => void
  triggerWrong: (tip?: string) => void
  triggerNotice: (mood: CompanionMood, text: string) => void
  triggerSleep: () => void
  wakeUp: () => void
}

const CompanionContext = createContext<CompanionContextValue | null>(null)

const INACTIVITY_MS = 90_000

export function CompanionProvider({ children }: { children: ReactNode }) {
  const [mood, setMood] = useState<CompanionMood>('idle')
  const [bubbleText, setBubbleText] = useState('加油！今天也一起专注学习吧！')
  const [showSpeedlines, setShowSpeedlines] = useState(false)
  const [streak, setStreak] = useState(0)
  const [todayCompleted, setTodayCompleted] = useState(0)
  const [dailyGoal, setDailyGoal] = useState(20)

  // Pomodoro state
  const [durationMinutes, setDurationMinutes] = useState(25)
  const [secondsLeft, setSecondsLeft] = useState(25 * 60)
  const [isRunning, setIsRunning] = useState(false)
  const [completedPomodoros, setCompletedPomodoros] = useState(0)
  const [isFullscreen, setIsFullscreen] = useState(false)

  useEffect(() => subscribeFullscreenChange(setIsFullscreen), [])

  const enterFullscreen = useCallback(() => {
    setIsFullscreen(true)
    setAppFullscreen(true)
  }, [])

  const exitFullscreen = useCallback(() => {
    setIsFullscreen(false)
    setAppFullscreen(false)
  }, [])

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev
      setAppFullscreen(next)
      return next
    })
  }, [])

  const speedlineTimerRef = useRef<number | null>(null)
  const moodRevertTimerRef = useRef<number | null>(null)
  const inactivityTimerRef = useRef<number | null>(null)
  const targetEndMsRef = useRef<number | null>(null)
  const scopeKeyRef = useRef<string>(getRuntimeScopeKey())
  const isRunningRef = useRef(isRunning)
  isRunningRef.current = isRunning

  const clearTimers = () => {
    if (speedlineTimerRef.current) window.clearTimeout(speedlineTimerRef.current)
    if (moodRevertTimerRef.current) window.clearTimeout(moodRevertTimerRef.current)
  }

  const triggerSpeedlines = useCallback(() => {
    setShowSpeedlines(false)
    // Next frame trigger to restart CSS animation cleanly
    window.requestAnimationFrame(() => {
      setShowSpeedlines(true)
      if (speedlineTimerRef.current) window.clearTimeout(speedlineTimerRef.current)
      speedlineTimerRef.current = window.setTimeout(() => setShowSpeedlines(false), 2700)
    })
  }, [])

  const triggerCorrect = useCallback(
    (customMessage?: string) => {
      setStreak((prev) => {
        const next = prev + 1
        const template = CHEER_LINES[next % CHEER_LINES.length]
        setBubbleText(customMessage ?? template.replace('{s}', String(next)))
        return next
      })
      setMood('cheering')
      triggerSpeedlines()
      if (moodRevertTimerRef.current) window.clearTimeout(moodRevertTimerRef.current)
      moodRevertTimerRef.current = window.setTimeout(() => {
        setMood((cur) => (cur === 'cheering' ? (isRunningRef.current ? 'focusing' : 'idle') : cur))
      }, 4500)
    },
    [triggerSpeedlines]
  )

  const triggerWrong = useCallback((tip?: string) => {
    setStreak(0)
    setMood('thinking')
    const base = tip && tip.trim().length > 0
      ? `小贴士：${tip.trim().slice(0, 56)}${tip.trim().length > 56 ? '…' : ''}`
      : THINK_LINES[Math.floor(Math.random() * THINK_LINES.length)]
    setBubbleText(base)
  }, [])

  const triggerNotice = useCallback((nextMood: CompanionMood, text: string) => {
    setMood(nextMood)
    setBubbleText(text)
  }, [])

  const triggerSleep = useCallback(() => {
    clearTimers()
    if (isRunningRef.current) {
      targetEndMsRef.current = null
      setIsRunning(false)
    }
    setMood('sleeping')
    setBubbleText('Zzz…小憩片刻，点击我可以叫醒我继续学哦。')
  }, [])

  const wakeUp = useCallback(() => {
    setMood(isRunningRef.current ? 'focusing' : 'idle')
    setBubbleText('唔…醒了！我们继续专注吧！')
  }, [])

  // Refresh today progress on initial mount & when runtime mode/serverUrl changes
  useEffect(() => {
    const syncDailyProgress = () => {
      api
        .getOverview()
        .then((ov) => setTodayCompleted(ov.completedToday))
        .catch(() => {})
      Promise.all([
        api.getSettings().catch(() => null),
        api.getStudyPlan().catch(() => null),
      ])
        .then(([st, pl]) => {
          if (pl?.enabled) {
            const summary = getTodayPlanSummary(pl)
            if (!summary.isRestDay && summary.effectiveTargetCount > 0) {
              setDailyGoal(summary.effectiveTargetCount)
              return
            }
          }
          if (st?.preferences?.dailyNewLimit) setDailyGoal(st.preferences.dailyNewLimit)
        })
        .catch(() => {})
    }

    syncDailyProgress()

    return subscribeRuntimeConfig((cfg) => {
      const nextScope = getRuntimeScopeKey(cfg)
      if (nextScope === scopeKeyRef.current) return
      scopeKeyRef.current = nextScope
      setStreak(0)
      setTodayCompleted(0)
      syncDailyProgress()
    })
  }, [])

  // Pomodoro tick (timestamp-based so background throttling never drifts)
  useEffect(() => {
    if (!isRunning) return
    if (targetEndMsRef.current === null) {
      targetEndMsRef.current = Date.now() + secondsLeft * 1000
    }
    const tick = () => {
      const endMs = targetEndMsRef.current
      if (endMs === null) return
      const remaining = Math.max(0, Math.ceil((endMs - Date.now()) / 1000))
      setSecondsLeft(remaining)
    }
    tick()
    const timer = window.setInterval(tick, 500)
    return () => window.clearInterval(timer)
  }, [isRunning])

  // Pomodoro completion side effects kept outside state updater to avoid StrictMode double-fire
  useEffect(() => {
    if (!isRunning || secondsLeft !== 0) return
    targetEndMsRef.current = null
    setIsRunning(false)
    setCompletedPomodoros((c) => c + 1)
    setMood('cheering')
    setBubbleText('番茄钟完成啦！太棒了，伸个懒腰休息一下吧！')
    triggerSpeedlines()
    setSecondsLeft(durationMinutes * 60)
    exitFullscreen()
  }, [secondsLeft, isRunning, durationMinutes, triggerSpeedlines, exitFullscreen])

  // Global inactivity watcher -> nap mode (includes wheel/touchmove/scroll)
  useEffect(() => {
    let lastResetAt = 0
    const resetInactivity = () => {
      const now = Date.now()
      if (now - lastResetAt < 250) return
      lastResetAt = now
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current)
      inactivityTimerRef.current = window.setTimeout(() => {
        if (!isRunningRef.current) {
          setMood((cur) => {
            if (cur === 'sleeping') return cur
            setBubbleText('好安静呀…我先趴桌打个盹，点我唤醒~')
            return 'sleeping'
          })
        }
      }, INACTIVITY_MS)
    }

    const events = ['mousemove', 'keydown', 'pointerdown', 'wheel', 'touchmove', 'scroll']
    events.forEach((ev) => window.addEventListener(ev, resetInactivity, { passive: true, capture: true }))
    resetInactivity()

    return () => {
      if (inactivityTimerRef.current) window.clearTimeout(inactivityTimerRef.current)
      events.forEach((ev) => window.removeEventListener(ev, resetInactivity, { capture: true }))
    }
  }, [])

  const setPomodoroMinutes = (minutes: number) => {
    if (minutes === durationMinutes) return
    targetEndMsRef.current = null
    setIsRunning(false)
    setDurationMinutes(minutes)
    setSecondsLeft(minutes * 60)
  }

  const startPomodoro = () => {
    targetEndMsRef.current = Date.now() + secondsLeft * 1000
    setIsRunning(true)
    setMood('focusing')
    setBubbleText(`专注计时开始！${Math.ceil(secondsLeft / 60)} 分钟内一起沉浸学习。`)
    enterFullscreen()
  }

  const pausePomodoro = () => {
    if (targetEndMsRef.current !== null) {
      const remaining = Math.max(0, Math.ceil((targetEndMsRef.current - Date.now()) / 1000))
      setSecondsLeft(remaining)
    }
    targetEndMsRef.current = null
    setIsRunning(false)
    setMood('idle')
    setBubbleText('已暂停计时，调整好状态再继续吧。')
  }

  const resetPomodoro = () => {
    targetEndMsRef.current = null
    setIsRunning(false)
    setSecondsLeft(durationMinutes * 60)
    setMood('idle')
    setBubbleText('计时已重置，随时重新出发！')
    exitFullscreen()
  }

  const incrementTodayCompleted = useCallback(() => {
    setTodayCompleted((n) => n + 1)
  }, [])

  return (
    <CompanionContext.Provider
      value={{
        mood,
        bubbleText,
        showSpeedlines,
        streak,
        todayCompleted,
        dailyGoal,
        durationMinutes,
        secondsLeft,
        isRunning,
        completedPomodoros,
        isFullscreen,
        setPomodoroMinutes,
        startPomodoro,
        pausePomodoro,
        resetPomodoro,
        enterFullscreen,
        exitFullscreen,
        toggleFullscreen,
        setTodayCompleted,
        incrementTodayCompleted,
        setDailyGoal,
        triggerCorrect,
        triggerWrong,
        triggerNotice,
        triggerSleep,
        wakeUp,
      }}
    >
      {children}
    </CompanionContext.Provider>
  )
}

export function useCompanion() {
  const ctx = useContext(CompanionContext)
  if (!ctx) throw new Error('useCompanion must be used inside CompanionProvider')
  return ctx
}
