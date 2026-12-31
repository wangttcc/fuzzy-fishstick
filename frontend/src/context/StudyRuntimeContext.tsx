import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api, streamFollowup } from '../api/client'
import { getRuntimeScopeKey, subscribeRuntimeConfig } from '../api/runtimeConfig'
import type { ActiveSessionSummary, AnswerResponse, ChatMessage, EvaluationResult } from '../types'
import {
  clearStudyDraftBySessionId,
  getActiveStudySessionId,
  setActiveStudySessionId as persistActiveStudySessionId,
} from '../utils/studyNav'

export interface StudyItemRuntime {
  submitting: boolean
  evalRes: AnswerResponse | null
  submitError: string
  followupStreaming: boolean
  followupHistory: ChatMessage[]
  followupError: string
}

const EMPTY_RUNTIME: StudyItemRuntime = {
  submitting: false,
  evalRes: null,
  submitError: '',
  followupStreaming: false,
  followupHistory: [],
  followupError: '',
}

function makeKey(sessionId: string, itemId: string): string {
  return `${sessionId}::${itemId}`
}

interface StudyRuntimeContextValue {
  activeSessionId: string | null
  activeSession: ActiveSessionSummary | null
  refreshActiveSession: () => Promise<ActiveSessionSummary | null>
  abandonActiveSession: (sessionId?: string) => Promise<void>
  getItemRuntime: (sessionId: string, itemId: string) => StudyItemRuntime
  clearItemRuntime: (sessionId: string, itemId: string) => void
  runSubmitAnswer: (
    sessionId: string,
    payload: {
      itemId: string
      quizType: string
      answer: string
      hintUsedCount: number
      durationMs: number
    }
  ) => Promise<AnswerResponse>
  runFollowup: (
    sessionId: string,
    payload: {
      itemId: string
      userAnswer: string
      evaluation: EvaluationResult
      history: ChatMessage[]
      message: string
      useReasoner: boolean
    }
  ) => Promise<void>
}

const StudyRuntimeContext = createContext<StudyRuntimeContextValue | null>(null)

export function StudyRuntimeProvider({ children }: { children: ReactNode }) {
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() =>
    getActiveStudySessionId()
  )
  const [activeSession, setActiveSession] = useState<ActiveSessionSummary | null>(null)
  const [runtimes, setRuntimes] = useState<Record<string, StudyItemRuntime>>({})

  const scopeKeyRef = useRef<string>(getRuntimeScopeKey())
  const epochRef = useRef(0)
  const abortsRef = useRef<Map<string, AbortController>>(new Map())

  const refreshActiveSession = useCallback(async (): Promise<ActiveSessionSummary | null> => {
    const epoch = epochRef.current
    try {
      const res = await api.getActiveSession()
      if (epoch !== epochRef.current) return null
      const session = res?.session ?? null
      setActiveSession(session)
      if (session) {
        persistActiveStudySessionId(session.id)
        setActiveSessionId(session.id)
      } else {
        persistActiveStudySessionId(null)
        setActiveSessionId(null)
      }
      return session
    } catch {
      return null
    }
  }, [])

  const abandonActiveSession = useCallback(async (sessionId?: string) => {
    const targetId = sessionId ?? activeSession?.id ?? activeSessionId ?? getActiveStudySessionId()
    if (!targetId) {
      setActiveSession(null)
      persistActiveStudySessionId(null)
      setActiveSessionId(null)
      return
    }
    try {
      await api.abandonSession(targetId)
    } catch {
      // Ignore if already finished/deleted
    }
    clearStudyDraftBySessionId(targetId)
    if (getActiveStudySessionId() === targetId || activeSession?.id === targetId) {
      persistActiveStudySessionId(null)
      setActiveSessionId(null)
      setActiveSession(null)
    }
    await refreshActiveSession()
  }, [activeSession, activeSessionId, refreshActiveSession])

  useEffect(() => {
    const syncSession = () => setActiveSessionId(getActiveStudySessionId())
    window.addEventListener('dteacher-active-session-changed', syncSession)
    void refreshActiveSession()
    return () => window.removeEventListener('dteacher-active-session-changed', syncSession)
  }, [refreshActiveSession])

  useEffect(() => {
    return subscribeRuntimeConfig((cfg) => {
      const nextScope = getRuntimeScopeKey(cfg)
      if (nextScope === scopeKeyRef.current) return
      scopeKeyRef.current = nextScope
      epochRef.current++
      abortsRef.current.forEach((ac) => ac.abort())
      abortsRef.current.clear()
      setRuntimes({})
      setActiveSession(null)
      setActiveSessionId(getActiveStudySessionId())
      void refreshActiveSession()
    })
  }, [refreshActiveSession])

  const patchRuntime = useCallback((key: string, updater: (prev: StudyItemRuntime) => StudyItemRuntime) => {
    setRuntimes((prev) => ({
      ...prev,
      [key]: updater(prev[key] ?? EMPTY_RUNTIME),
    }))
  }, [])

  const getItemRuntime = useCallback(
    (sessionId: string, itemId: string): StudyItemRuntime => {
      if (!sessionId || !itemId) return EMPTY_RUNTIME
      return runtimes[makeKey(sessionId, itemId)] ?? EMPTY_RUNTIME
    },
    [runtimes]
  )

  const clearItemRuntime = useCallback((sessionId: string, itemId: string) => {
    const key = makeKey(sessionId, itemId)
    const ac = abortsRef.current.get(key)
    if (ac) {
      ac.abort()
      abortsRef.current.delete(key)
    }
    setRuntimes((prev) => {
      if (!(key in prev)) return prev
      const copy = { ...prev }
      delete copy[key]
      return copy
    })
  }, [])

  const runSubmitAnswer: StudyRuntimeContextValue['runSubmitAnswer'] = useCallback(
    async (sessionId, payload) => {
      const key = makeKey(sessionId, payload.itemId)
      const epoch = epochRef.current
      patchRuntime(key, (prev) => ({
        ...prev,
        submitting: true,
        submitError: '',
      }))
      try {
        const res = await api.submitAnswer(sessionId, payload)
        if (epoch === epochRef.current) {
          patchRuntime(key, (prev) => ({
            ...prev,
            submitting: false,
            evalRes: res,
            submitError: '',
          }))
        }
        return res
      } catch (e: any) {
        if (epoch === epochRef.current) {
          patchRuntime(key, (prev) => ({
            ...prev,
            submitting: false,
            submitError: e?.message ?? '判分失败',
          }))
        }
        throw e
      }
    },
    [patchRuntime]
  )

  const runFollowup: StudyRuntimeContextValue['runFollowup'] = useCallback(
    async (sessionId, payload) => {
      const key = makeKey(sessionId, payload.itemId)
      const epoch = epochRef.current

      abortsRef.current.get(key)?.abort()
      const ac = new AbortController()
      abortsRef.current.set(key, ac)

      const prevHistory = payload.history
      const initialHistory: ChatMessage[] = [
        ...prevHistory,
        { role: 'user', content: payload.message },
        { role: 'assistant', content: '' },
      ]

      patchRuntime(key, (prev) => ({
        ...prev,
        followupStreaming: true,
        followupHistory: initialHistory,
        followupError: '',
      }))

      let receivedDelta = false
      try {
        await streamFollowup(
          sessionId,
          payload,
          (delta) => {
            if (epoch !== epochRef.current || ac.signal.aborted) return
            receivedDelta = true
            patchRuntime(key, (prev) => {
              const copy = [...prev.followupHistory]
              const last = copy[copy.length - 1]
              if (last && last.role === 'assistant') {
                copy[copy.length - 1] = { ...last, content: last.content + delta }
              }
              return { ...prev, followupHistory: copy }
            })
          },
          ac.signal
        )
      } catch (e: any) {
        if (epoch !== epochRef.current) return
        if (e?.name !== 'AbortError') {
          patchRuntime(key, (prev) => ({
            ...prev,
            followupHistory: receivedDelta ? prev.followupHistory : prevHistory,
            followupError: e?.message ?? '追问失败',
          }))
        }
      } finally {
        if (abortsRef.current.get(key) === ac) {
          abortsRef.current.delete(key)
        }
        if (epoch === epochRef.current) {
          patchRuntime(key, (prev) => ({
            ...prev,
            followupStreaming: false,
          }))
        }
      }
    },
    [patchRuntime]
  )

  return (
    <StudyRuntimeContext.Provider
      value={{
        activeSessionId,
        activeSession,
        refreshActiveSession,
        abandonActiveSession,
        getItemRuntime,
        clearItemRuntime,
        runSubmitAnswer,
        runFollowup,
      }}
    >
      {children}
    </StudyRuntimeContext.Provider>
  )
}

export function useStudyRuntime() {
  const ctx = useContext(StudyRuntimeContext)
  if (!ctx) throw new Error('useStudyRuntime must be used inside StudyRuntimeProvider')
  return ctx
}
