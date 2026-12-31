import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Lightbulb,
  Send,
  Mic,
  MicOff,
  CheckCircle2,
  XCircle,
  AlertCircle,
  MessageSquare,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Eye,
} from 'lucide-react'
import { api } from '../api/client'
import type { AnswerResponse, ChatMessage, SessionNextResponse } from '../types'
import { getModuleView } from '../modules/registry'
import { WhaleProgressBar } from '../components/WhaleProgressBar'
import { MarkdownContent } from '../components/MarkdownContent'
import { useCompanion } from '../context/CompanionContext'
import { useStudyRuntime } from '../context/StudyRuntimeContext'
import {
  clearStudyDraftBySessionId,
  getActiveStudySessionId,
  getStudyDraftStoragePrefix,
  getStudyReturnTarget,
  saveStudyReturnTarget,
  setActiveStudySessionId,
} from '../utils/studyNav'

const QUIZ_TYPE_LABELS: Record<string, string> = {
  OpenQa: '问答判分',
  Flashcard: '闪卡速记',
  Feynman: '费曼讲解',
  Spell: '拼写默写',
  Complexity: '复杂度快答',
  CodeRecall: '代码默写',
}

const ratingButtons = [
  { rating: 1, label: '忘了', desc: 'Again', bg: 'var(--danger-soft)', color: 'var(--danger)' },
  { rating: 2, label: '困难', desc: 'Hard', bg: 'var(--warn-soft)', color: 'var(--warn)' },
  { rating: 3, label: '良好', desc: 'Good', bg: 'var(--success-soft)', color: 'var(--success)' },
  { rating: 4, label: '简单', desc: 'Easy', bg: 'var(--accent-soft)', color: 'var(--accent)' },
]

interface StudyDraft {
  itemId: string
  activeQuizType: string
  answer: string
  hints: string[]
  hintUsedCount: number
  evalRes: AnswerResponse | null
  revealedRef: Record<string, any> | null
  revealedSuggested: number
  showRef: boolean
  followupOpen: boolean
  followupInput: string
  followupHistory: ChatMessage[]
  useReasoner: boolean
  elapsedMs?: number
  updatedAt?: number
}

const MAX_STUDY_DRAFTS = 5

function getStudyDraftKey(sessionId: string): string {
  return `${getStudyDraftStoragePrefix()}${sessionId}`
}

function pruneStudyDrafts(): void {
  try {
    const prefix = getStudyDraftStoragePrefix()
    const entries: { key: string; updatedAt: number }[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith(prefix)) continue
      try {
        const parsed = JSON.parse(localStorage.getItem(k) || '{}')
        entries.push({ key: k, updatedAt: typeof parsed?.updatedAt === 'number' ? parsed.updatedAt : 0 })
      } catch {
        entries.push({ key: k, updatedAt: 0 })
      }
    }
    if (entries.length > MAX_STUDY_DRAFTS) {
      entries.sort((a, b) => a.updatedAt - b.updatedAt)
      for (const e of entries.slice(0, entries.length - MAX_STUDY_DRAFTS)) {
        localStorage.removeItem(e.key)
      }
    }
  } catch {
    // ignore
  }
}

function readStudyDraft(sessionId: string): StudyDraft | null {
  try {
    const raw =
      localStorage.getItem(getStudyDraftKey(sessionId)) ??
      sessionStorage.getItem(`dteacher_study_draft:${sessionId}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StudyDraft>
    if (!parsed || typeof parsed.itemId !== 'string' || typeof parsed.activeQuizType !== 'string') {
      return null
    }
    return {
      itemId: parsed.itemId,
      activeQuizType: parsed.activeQuizType,
      answer: typeof parsed.answer === 'string' ? parsed.answer : '',
      hints: Array.isArray(parsed.hints) ? parsed.hints.filter((h): h is string => typeof h === 'string') : [],
      hintUsedCount: typeof parsed.hintUsedCount === 'number' ? parsed.hintUsedCount : 0,
      evalRes: parsed.evalRes ?? null,
      revealedRef: parsed.revealedRef ?? null,
      revealedSuggested: typeof parsed.revealedSuggested === 'number' ? parsed.revealedSuggested : 3,
      showRef: Boolean(parsed.showRef),
      followupOpen: Boolean(parsed.followupOpen),
      followupInput: typeof parsed.followupInput === 'string' ? parsed.followupInput : '',
      followupHistory: Array.isArray(parsed.followupHistory) ? parsed.followupHistory : [],
      useReasoner: Boolean(parsed.useReasoner),
      elapsedMs: typeof parsed.elapsedMs === 'number' ? parsed.elapsedMs : 0,
    }
  } catch {
    return null
  }
}

function writeStudyDraft(sessionId: string, draft: StudyDraft): void {
  try {
    localStorage.setItem(getStudyDraftKey(sessionId), JSON.stringify({ ...draft, updatedAt: Date.now() }))
    pruneStudyDrafts()
  } catch {
    // ignore storage quota/privacy errors
  }
}

function clearStudyDraft(sessionId: string): void {
  clearStudyDraftBySessionId(sessionId)
}

export function StudyPage() {
  const { sessionId } = useParams<{ sessionId: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { triggerCorrect, triggerWrong, incrementTodayCompleted } = useCompanion()
  const {
    getItemRuntime,
    clearItemRuntime,
    runSubmitAnswer,
    runFollowup,
    refreshActiveSession,
    abandonActiveSession,
  } = useStudyRuntime()
  const returnTarget = getStudyReturnTarget(sessionId, location.state)
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false)
  const [leavingActionBusy, setLeavingActionBusy] = useState(false)

  const [data, setData] = useState<SessionNextResponse | null>(null)
  const [answer, setAnswer] = useState('')
  const [hints, setHints] = useState<string[]>([])
  const [hintUsedCount, setHintUsedCount] = useState(0)
  const [evalRes, setEvalRes] = useState<AnswerResponse | null>(null)
  const [revealedRef, setRevealedRef] = useState<Record<string, any> | null>(null)
  const [revealedSuggested, setRevealedSuggested] = useState<number>(3)
  const [showRef, setShowRef] = useState(false)
  const [showDraftInReveal, setShowDraftInReveal] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [loadingHint, setLoadingHint] = useState(false)
  const [switchingQuizType, setSwitchingQuizType] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  // Follow-up streaming state
  const [followupOpen, setFollowupOpen] = useState(false)
  const [followupInput, setFollowupInput] = useState('')
  const [followupHistory, setFollowupHistory] = useState<ChatMessage[]>([])
  const [streaming, setStreaming] = useState(false)
  const [useReasoner, setUseReasoner] = useState(false)
  const requestSeqRef = useRef(0)
  const followupBottomRef = useRef<HTMLDivElement | null>(null)

  // Voice dictation
  const [listening, setListening] = useState(false)
  const recognitionRef = useRef<any>(null)
  const startTimeRef = useRef<number>(Date.now())
  const baseElapsedRef = useRef<number>(0)

  const currentItemId = data?.item?.id ?? ''
  const itemRuntime = sessionId && currentItemId ? getItemRuntime(sessionId, currentItemId) : null

  // Sync live results from StudyRuntimeContext when returning from another page
  useEffect(() => {
    if (!itemRuntime || !currentItemId) return
    if (itemRuntime.submitting) {
      setSubmitting(true)
    } else if (itemRuntime.evalRes && !evalRes) {
      setEvalRes(itemRuntime.evalRes)
      setSubmitting(false)
      if (itemRuntime.evalRes.evaluation.isSelfEvalFallback) {
        setShowRef(true)
      }
    } else if (itemRuntime.submitError && submitting) {
      setError(itemRuntime.submitError)
      setSubmitting(false)
    }

    if (itemRuntime.followupHistory.length > 0) {
      setFollowupHistory(itemRuntime.followupHistory)
      setFollowupOpen(true)
    }
    setStreaming(itemRuntime.followupStreaming)
    if (itemRuntime.followupError) {
      setError(itemRuntime.followupError)
    }
  }, [itemRuntime, currentItemId])

  useEffect(() => {
    if (followupOpen && followupHistory.length > 0) {
      followupBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [followupOpen, followupHistory])

  function stopVoice() {
    const rec = recognitionRef.current
    recognitionRef.current = null
    if (rec) {
      try {
        rec.stop()
      } catch {
        // ignore
      }
    }
    setListening(false)
  }

  function resetQuestionState() {
    stopVoice()
    setAnswer('')
    setHints([])
    setHintUsedCount(0)
    setEvalRes(null)
    setRevealedRef(null)
    setRevealedSuggested(3)
    setShowRef(false)
    setShowDraftInReveal(false)
    setFollowupHistory([])
    setFollowupOpen(false)
    setFollowupInput('')
    setStreaming(false)
    baseElapsedRef.current = 0
    startTimeRef.current = Date.now()
  }

  async function loadNext(options?: { restoreDraft?: boolean }) {
    if (!sessionId) return
    const seq = ++requestSeqRef.current
    try {
      setError('')
      const savedDraft = options?.restoreDraft ? readStudyDraft(sessionId) : null
      let next = await api.getNextQuestion(sessionId, savedDraft?.activeQuizType)
      if (seq !== requestSeqRef.current) return

      if (savedDraft && !next.done && next.item && next.item.id !== savedDraft.itemId) {
        clearStudyDraft(sessionId)
        next = await api.getNextQuestion(sessionId)
        if (seq !== requestSeqRef.current) return
      }

      if (next.done) {
        clearStudyDraft(sessionId)
        if (getActiveStudySessionId() === sessionId) {
          setActiveStudySessionId(null)
        }
        resetQuestionState()
        setData(next)
        void refreshActiveSession()
        return
      }

      setActiveStudySessionId(sessionId)
      void refreshActiveSession()

      if (savedDraft && next.item && savedDraft.itemId === next.item.id) {
        stopVoice()
        setAnswer(savedDraft.answer)
        setHints(savedDraft.hints)
        setHintUsedCount(savedDraft.hintUsedCount)
        setEvalRes(savedDraft.evalRes)
        setRevealedRef(savedDraft.revealedRef)
        setRevealedSuggested(savedDraft.revealedSuggested)
        setShowRef(savedDraft.showRef)
        setFollowupOpen(savedDraft.followupOpen)
        setFollowupInput(savedDraft.followupInput)
        setFollowupHistory(savedDraft.followupHistory)
        setUseReasoner(savedDraft.useReasoner)
        setStreaming(false)
        baseElapsedRef.current = savedDraft.elapsedMs ?? 0
        startTimeRef.current = Date.now()
        setData(next)
        return
      }

      resetQuestionState()
      setData(next)
    } catch (e: any) {
      if (seq !== requestSeqRef.current) return
      if (getActiveStudySessionId() === sessionId) {
        setActiveStudySessionId(null)
      }
      setError(e.message ?? '加载题目失败')
    }
  }

  async function handleStartFreshSession() {
    try {
      setError('')
      const res = await api.createSession({ mode: 'Daily' })
      saveStudyReturnTarget(res.id, returnTarget)
      setActiveStudySessionId(res.id)
      navigate(`/study/${res.id}`, { replace: true, state: returnTarget })
    } catch (e: any) {
      setError(e?.message ?? '无法创建新会话')
    }
  }

  async function handleSwitchQuizType(nextQuizType: string) {
    if (
      !sessionId ||
      !data?.item ||
      evalRes ||
      revealedRef ||
      submitting ||
      switchingQuizType ||
      nextQuizType === data.item.activeQuizType
    ) {
      return
    }
    stopVoice()
    const seq = ++requestSeqRef.current
    const currentItemId = data.item.id
    try {
      setSwitchingQuizType(true)
      setError('')
      const next = await api.getNextQuestion(sessionId, nextQuizType)
      if (seq !== requestSeqRef.current) return

      if (!next.done && next.item?.id === currentItemId) {
        setData(next)
      } else {
        if (next.done) clearStudyDraft(sessionId)
        resetQuestionState()
        setData(next)
      }
    } catch (e: any) {
      if (seq !== requestSeqRef.current) return
      setError(e.message ?? '切换题型失败')
    } finally {
      if (seq === requestSeqRef.current) {
        setSwitchingQuizType(false)
      }
    }
  }

  useEffect(() => {
    loadNext({ restoreDraft: true })
    return () => {
      requestSeqRef.current++
      stopVoice()
    }
  }, [sessionId])

  useEffect(() => {
    if (!sessionId || !data || data.done || !data.item) return
    writeStudyDraft(sessionId, {
      itemId: data.item.id,
      activeQuizType: data.item.activeQuizType,
      answer,
      hints,
      hintUsedCount,
      evalRes,
      revealedRef,
      revealedSuggested,
      showRef,
      followupOpen,
      followupInput,
      followupHistory,
      useReasoner,
      elapsedMs: baseElapsedRef.current + (Date.now() - startTimeRef.current),
    })
  }, [
    sessionId,
    data,
    answer,
    hints,
    hintUsedCount,
    evalRes,
    revealedRef,
    revealedSuggested,
    showRef,
    followupOpen,
    followupInput,
    followupHistory,
    useReasoner,
  ])

  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(''), 2200)
    return () => window.clearTimeout(t)
  }, [notice])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (submitting || streaming || !data?.item) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement | null
      const tag = el?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || el?.isContentEditable) return
      const isRevealed = Boolean(evalRes || revealedRef)
      if (!isRevealed && data.item.activeQuizType === 'Flashcard' && e.code === 'Space') {
        e.preventDefault()
        void handleReveal(3)
        return
      }
      if (isRevealed && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault()
        handleRate(Number(e.key))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [evalRes, revealedRef, submitting, streaming, data, answer, hintUsedCount, followupHistory])

  async function handleHint() {
    if (!sessionId || !data?.item || loadingHint || hints.length >= 3) return
    const nextLevel = Math.min(3, hints.length + 1)
    try {
      setLoadingHint(true)
      const res = await api.requestHint(sessionId, data.item.id, nextLevel)
      setHints((prev) => [...prev, res.hint])
      setHintUsedCount(res.hintUsedCount)
      triggerWrong(res.hint)
    } catch (e: any) {
      setError(e.message ?? '获取提示失败')
    } finally {
      setLoadingHint(false)
    }
  }

  async function handleSubmit() {
    if (!sessionId || !data?.item || submitting) return
    stopVoice()
    try {
      setSubmitting(true)
      setError('')
      const durationMs = baseElapsedRef.current + (Date.now() - startTimeRef.current)
      const res = await runSubmitAnswer(sessionId, {
        itemId: data.item.id,
        quizType: data.item.activeQuizType,
        answer,
        hintUsedCount,
        durationMs,
      })
      setEvalRes(res)
      if (res.evaluation.isSelfEvalFallback) {
        setShowRef(true)
      } else if (res.evaluation.verdict === 'correct') {
        triggerCorrect()
      } else {
        triggerWrong(res.evaluation.missedPoints?.[0] ?? res.evaluation.feedback)
      }
    } catch (e: any) {
      setError(e.message ?? '判分失败')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleReveal(defaultSuggested: number) {
    if (!sessionId || !data?.item || submitting) return
    stopVoice()
    try {
      setSubmitting(true)
      setError('')
      const res = await api.revealAnswer(sessionId, data.item.id)
      setRevealedRef(res.referencePayload ?? {})
      setRevealedSuggested(defaultSuggested)
      setShowRef(true)
    } catch (e: any) {
      setError(e.message ?? '获取参考答案失败')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRate(finalRating: number) {
    if (!sessionId || !data?.item || submitting) return
    stopVoice()
    const itemId = data.item.id
    try {
      setSubmitting(true)
      const durationMs = baseElapsedRef.current + (Date.now() - startTimeRef.current)
      const res = await api.confirmRating(sessionId, {
        itemId,
        quizType: data.item.activeQuizType,
        promptSnapshot: JSON.stringify(data.quiz ?? {}),
        userAnswer: answer,
        hintUsedCount,
        evaluation: evalRes?.evaluation ?? null,
        followupHistory,
        finalRating,
        durationMs,
        requeueOnAgain: finalRating === 1,
      })
      if (!evalRes || evalRes.evaluation.isSelfEvalFallback) {
        if (finalRating >= 3) triggerCorrect()
        else triggerWrong()
      }
      if (res.requeued) {
        setNotice('已加入本轮末尾再巩固一次')
      }
      clearItemRuntime(sessionId, itemId)
      clearStudyDraft(sessionId)
      if (!res.requeued) {
        incrementTodayCompleted()
      }
      await loadNext({ restoreDraft: false })
    } catch (e: any) {
      setError(e.message ?? '保存评级失败')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleFollowup() {
    if (!sessionId || !data?.item || (!evalRes && !revealedRef) || !followupInput.trim() || streaming) return
    const msg = followupInput.trim()
    setFollowupInput('')
    setFollowupOpen(true)

    const evalForFollowup = evalRes?.evaluation ?? {
      score: 0,
      verdict: 'incorrect' as const,
      matchedPoints: [],
      missedPoints: [],
      feedback: '用户直接查看了参考答案，请解答追问。',
      suggestedRating: revealedSuggested,
      usedLlm: false,
      isSelfEvalFallback: true,
    }

    await runFollowup(sessionId, {
      itemId: data.item.id,
      userAnswer: answer,
      evaluation: evalForFollowup,
      history: followupHistory,
      message: msg,
      useReasoner,
    })
  }

  function toggleVoice() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) {
      setError('当前浏览器不支持语音输入（Web Speech API）。')
      return
    }
    if (listening) {
      stopVoice()
      return
    }
    try {
      const rec = new SR()
      recognitionRef.current = rec
      rec.lang = data?.item?.moduleType === 'vocab' ? 'en-US' : 'zh-CN'
      rec.interimResults = false
      rec.onresult = (ev: any) => {
        if (recognitionRef.current !== rec) return
        const text = ev.results?.[0]?.[0]?.transcript ?? ''
        if (text) setAnswer((prev) => (prev ? `${prev} ${text}` : text))
      }
      rec.onend = () => {
        if (recognitionRef.current !== rec) return
        recognitionRef.current = null
        setListening(false)
      }
      rec.onerror = (ev: any) => {
        if (recognitionRef.current !== rec) return
        recognitionRef.current = null
        setListening(false)
        const code = ev?.error
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setError('未获得麦克风权限，请在浏览器设置中允许录音。')
        } else if (code === 'no-speech') {
          setNotice('未检测到语音输入，请重试。')
        } else {
          setError('语音识别出错，请重试或改用键盘输入。')
        }
      }
      setListening(true)
      rec.start()
    } catch {
      recognitionRef.current = null
      setListening(false)
      setError('无法启动语音识别，请检查麦克风设备或权限。')
    }
  }

  if (!data) {
    if (error) {
      return (
        <div className="max-w-lg mx-auto py-12 text-center space-y-4 dt-panel p-6">
          <div className="text-sm font-semibold" style={{ color: 'var(--danger)' }}>
            {error}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate(returnTarget.returnTo)}
              className="dt-btn-secondary px-4 py-2 text-xs md:text-sm"
            >
              {returnTarget.returnLabel}
            </button>
            <button
              type="button"
              onClick={() => void handleStartFreshSession()}
              className="dt-btn-primary px-4 py-2 text-xs md:text-sm"
            >
              开启新抽查
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="py-16 text-center text-sm" style={{ color: 'var(--text-muted-on-app)' }}>
        正在加载抽查题目...
      </div>
    )
  }

  if (data.done) {
    return (
      <div className="max-w-lg mx-auto py-12 text-center space-y-5 dt-panel p-6">
        <div
          className="w-16 h-16 mx-auto flex items-center justify-center"
          style={{
            backgroundColor: 'var(--success-soft)',
            color: 'var(--success)',
            border: 'var(--border-width) solid var(--border-color)',
            borderRadius: 'var(--radius-card)',
          }}
        >
          <CheckCircle2 className="w-9 h-9" />
        </div>
        <h1 className="text-2xl font-extrabold dt-heading">本轮抽查已完成！</h1>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          已完成 <b style={{ color: 'var(--text-primary)' }}>{data.completedCount}</b> / {data.totalCount} 道知识点，FSRS 复习计划已更新。
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate(returnTarget.returnTo)}
            className="dt-btn-primary px-5 py-2.5 text-sm"
          >
            {returnTarget.returnLabel}
          </button>
          {returnTarget.returnTo !== '/' && (
            <button
              type="button"
              onClick={() => navigate('/')}
              className="dt-btn-secondary px-5 py-2.5 text-sm"
            >
              返回学习计划
            </button>
          )}
        </div>
      </div>
    )
  }

  const item = data.item!
  const { QuizView, ReferenceView } = getModuleView(item.moduleType)
  const isRevealed = Boolean(evalRes || revealedRef)
  const activeReferencePayload = evalRes?.referencePayload ?? revealedRef ?? {}
  const suggested = evalRes?.evaluation.suggestedRating ?? revealedSuggested

  return (
    <div className="max-w-3xl mx-auto space-y-4 md:space-y-5">
      {/* Top progress bar */}
      <div className="dt-panel p-3.5 md:p-4 flex items-center gap-3 md:gap-4">
        <button
          type="button"
          onClick={() => {
            if (data.done) navigate(returnTarget.returnTo)
            else setLeaveConfirmOpen(true)
          }}
          title={returnTarget.returnLabel}
          className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          返回
        </button>
        <div className="flex-1 min-w-0">
          <WhaleProgressBar label="本次进度" value={data.completedCount} max={data.totalCount} />
        </div>
      </div>

      {notice && (
        <div
          className="dt-panel px-3 py-2 text-xs font-semibold text-center"
          style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          className="dt-panel p-3 text-sm"
          style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
        >
          {error}
        </div>
      )}

      {/* Question Card */}
      <div className="dt-panel p-4 md:p-6 space-y-4 md:space-y-5">
        <div
          className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
              {item.deckName}
            </span>
            {item.lapses > 0 && (
              <span
                className="px-2 py-0.5 font-bold"
                style={{
                  backgroundColor: 'var(--danger-soft)',
                  color: 'var(--danger)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                遗忘 {item.lapses} 次
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {item.supportedQuizTypes.map((qt) => {
              const active = qt === item.activeQuizType
              return (
                <button
                  key={qt}
                  type="button"
                  disabled={isRevealed || switchingQuizType || submitting}
                  onClick={() => handleSwitchQuizType(qt)}
                  className={`${active ? 'dt-btn-primary' : 'dt-btn-secondary'} px-2.5 py-1 text-xs font-bold`}
                  style={{ boxShadow: active ? '2px 2px 0 var(--border-color)' : 'none' }}
                >
                  {QUIZ_TYPE_LABELS[qt] ?? qt}
                </button>
              )
            })}
          </div>
        </div>

        <QuizView quiz={data.quiz ?? {}} activeQuizType={item.activeQuizType} />

        {/* Hints */}
        {hints.length > 0 && (
          <div className="space-y-2">
            {hints.map((h, i) => (
              <div
                key={i}
                className="p-3 text-sm flex gap-2"
                style={{
                  backgroundColor: 'var(--warn-soft)',
                  color: 'var(--text-primary)',
                  border: '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                <Lightbulb className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--warn)' }} />
                <span><b>提示 {i + 1}：</b>{h}</span>
              </div>
            ))}
          </div>
        )}

        {/* Answer Input / Flashcard Flip */}
        {!isRevealed && item.activeQuizType === 'Flashcard' && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              disabled={hints.length >= 3}
              onClick={handleHint}
              className="dt-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold"
              style={{
                backgroundColor: 'var(--warn-soft)',
                color: 'var(--warn)',
                boxShadow: 'none',
              }}
            >
              <Lightbulb className="w-3.5 h-3.5" />
              提示 ({hints.length}/3)
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleReveal(3)}
              className="dt-btn-primary inline-flex items-center gap-1.5 px-6 py-2.5 text-sm"
            >
              <Eye className="w-4 h-4" />
              翻面看答案
            </button>
          </div>
        )}

        {!isRevealed && item.activeQuizType !== 'Flashcard' && (
          <div className="space-y-3 pt-1">
            <textarea
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault()
                  void handleSubmit()
                }
              }}
              rows={item.moduleType === 'vocab' && item.activeQuizType === 'Spell' ? 2 : 4}
              placeholder={
                item.moduleType === 'vocab' && item.activeQuizType === 'Spell'
                  ? '输入英文单词拼写...'
                  : '输入你的理解、核心要点或代码（Ctrl+Enter 提交判分）...'
              }
              className={`dt-input w-full px-3.5 py-2.5 text-sm ${
                item.activeQuizType === 'CodeRecall' ? 'font-mono' : ''
              }`}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={hints.length >= 3}
                  onClick={handleHint}
                  className="dt-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold"
                  style={{
                    backgroundColor: 'var(--warn-soft)',
                    color: 'var(--warn)',
                    boxShadow: 'none',
                  }}
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  提示 ({hints.length}/3)
                </button>
                <button
                  type="button"
                  onClick={toggleVoice}
                  className="dt-btn-secondary inline-flex items-center gap-1 px-3 py-2 text-xs font-bold"
                  style={{
                    backgroundColor: listening ? 'var(--danger-soft)' : 'var(--bg-surface)',
                    color: listening ? 'var(--danger)' : 'var(--text-primary)',
                    boxShadow: 'none',
                  }}
                >
                  {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  {listening ? '录音中' : '口述'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleReveal(1)}
                  className="dt-btn-secondary inline-flex items-center gap-1 px-3 py-2 text-xs font-bold"
                  style={{ boxShadow: 'none' }}
                >
                  <Eye className="w-3.5 h-3.5" />
                  直接看答案
                </button>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="dt-btn-primary inline-flex items-center gap-1.5 px-5 py-2 text-sm"
              >
                <Send className="w-4 h-4" />
                {submitting ? '判分中...' : '提交判分'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Evaluation / Revealed Answer Card */}
      {isRevealed && (
        <div className="dt-panel p-4 md:p-6 space-y-4">
          {evalRes ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {evalRes.evaluation.verdict === 'correct' ? (
                    <CheckCircle2 className="w-5 h-5" style={{ color: 'var(--success)' }} />
                  ) : evalRes.evaluation.verdict === 'partial' ? (
                    <AlertCircle className="w-5 h-5" style={{ color: 'var(--warn)' }} />
                  ) : (
                    <XCircle className="w-5 h-5" style={{ color: 'var(--danger)' }} />
                  )}
                  <span className="font-extrabold text-lg dt-heading">
                    得分 {Math.round(evalRes.evaluation.score * 100)} 分
                  </span>
                </div>
                <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  建议：<b style={{ color: 'var(--text-primary)' }}>{ratingButtons.find((b) => b.rating === suggested)?.label}</b>
                </span>
              </div>

              <div className="text-sm leading-relaxed">
                <MarkdownContent content={evalRes.evaluation.feedback} />
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-sm">
                {evalRes.evaluation.matchedPoints.length > 0 && (
                  <div
                    className="p-3"
                    style={{
                      backgroundColor: 'var(--success-soft)',
                      border: '1.5px solid var(--border-color)',
                      borderRadius: 'var(--radius-btn)',
                    }}
                  >
                    <div className="font-bold mb-1" style={{ color: 'var(--success)' }}>命中要点</div>
                    <ul className="space-y-0.5 list-disc list-inside text-xs" style={{ color: 'var(--text-primary)' }}>
                      {evalRes.evaluation.matchedPoints.map((p, i) => <li key={i}>{p}</li>)}
                    </ul>
                  </div>
                )}
                {evalRes.evaluation.missedPoints.length > 0 && (
                  <div
                    className="p-3"
                    style={{
                      backgroundColor: 'var(--danger-soft)',
                      border: '1.5px solid var(--border-color)',
                      borderRadius: 'var(--radius-btn)',
                    }}
                  >
                    <div className="font-bold mb-1" style={{ color: 'var(--danger)' }}>遗漏 / 待补充</div>
                    <ul className="space-y-0.5 list-disc list-inside text-xs" style={{ color: 'var(--text-primary)' }}>
                      {evalRes.evaluation.missedPoints.map((p, i) => <li key={i}>{p}</li>)}
                    </ul>
                  </div>
                )}
              </div>

              {evalRes.evaluation.mnemonic && (
                <div
                  className="p-3 text-xs"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--text-primary)',
                    border: '1.5px solid var(--border-color)',
                    borderRadius: 'var(--radius-btn)',
                  }}
                >
                  <Sparkles className="w-3.5 h-3.5 inline mr-1" style={{ color: 'var(--accent)' }} />
                  <b>助记：</b>{evalRes.evaluation.mnemonic}
                </div>
              )}

              {/* Reference answer toggle */}
              <div className="border-t pt-3" style={{ borderColor: 'var(--border-color)' }}>
                <button
                  type="button"
                  onClick={() => setShowRef((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-bold cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {showRef ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  {showRef ? '收起参考答案' : '展开参考答案'}
                </button>
                {showRef && (
                  <div className="mt-3 p-4 dt-panel-alt">
                    <ReferenceView payload={activeReferencePayload} />
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-3">
              {answer.trim() && (
                <div className="dt-panel-alt p-3 text-xs space-y-1.5">
                  <button
                    type="button"
                    onClick={() => setShowDraftInReveal((v) => !v)}
                    className="inline-flex items-center gap-1 font-bold cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {showDraftInReveal ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    我的作答草稿（对照自评）
                  </button>
                  {showDraftInReveal && (
                    <div className="whitespace-pre-wrap leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                      {answer}
                    </div>
                  )}
                </div>
              )}
              <div className="p-4 dt-panel-alt">
                <ReferenceView payload={activeReferencePayload} />
              </div>
            </div>
          )}

          {/* SSE Follow-up drawer */}
          <div className="border-t pt-3 space-y-3" style={{ borderColor: 'var(--border-color)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setFollowupOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer"
                style={{ color: 'var(--accent)' }}
              >
                <MessageSquare className="w-4 h-4" />
                {followupOpen ? '收起 D老师连环追问' : '向 D老师继续追问（SSE 流式）'}
              </button>
              {followupOpen && (
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={useReasoner}
                    onChange={(e) => setUseReasoner(e.target.checked)}
                  />
                  启用 Reasoner 深度推理
                </label>
              )}
            </div>

            {followupOpen && (
              <div className="space-y-3">
                {followupHistory.length > 0 && (
                  <div className="max-h-64 overflow-y-auto space-y-2 p-3 dt-panel-alt">
                    {followupHistory.map((m, idx) => (
                      <div
                        key={idx}
                        className={`text-xs leading-relaxed p-2.5 ${m.role === 'user' ? 'ml-6 whitespace-pre-wrap' : 'mr-6'}`}
                        style={{
                          backgroundColor: m.role === 'user' ? 'var(--accent)' : 'var(--bg-surface)',
                          color: m.role === 'user' ? 'var(--accent-text)' : 'var(--text-primary)',
                          border: '1.5px solid var(--border-color)',
                          borderRadius: 'var(--radius-btn)',
                        }}
                      >
                        {m.role === 'assistant' ? (
                          m.content ? (
                            <MarkdownContent content={m.content} />
                          ) : (
                            streaming ? '思考中...' : ''
                          )
                        ) : (
                          m.content
                        )}
                      </div>
                    ))}
                    <div ref={followupBottomRef} />
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={followupInput}
                    onChange={(e) => setFollowupInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return
                      if (e.key === 'Enter') void handleFollowup()
                    }}
                    placeholder="例如：那在高并发下这里会出现什么问题？"
                    className="dt-input flex-1 min-w-0 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={streaming || !followupInput.trim()}
                    onClick={handleFollowup}
                    className="dt-btn-primary px-3.5 py-2 text-xs shrink-0"
                  >
                    追问
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* FSRS 1-4 Rating Bar */}
          <div className="border-t pt-4" style={{ borderColor: 'var(--border-color)' }}>
            <div className="grid grid-cols-4 gap-2">
              {ratingButtons.map((btn) => {
                const isSuggested = btn.rating === suggested
                return (
                  <button
                    key={btn.rating}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleRate(btn.rating)}
                    className="flex flex-col items-center justify-center min-h-[62px] py-2.5 px-1 text-sm font-extrabold transition active:translate-y-0.5 cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: btn.bg,
                      color: btn.color,
                      border: isSuggested
                        ? '3px solid var(--accent)'
                        : 'var(--border-width) solid var(--border-color)',
                      borderRadius: 'var(--radius-btn)',
                      boxShadow: isSuggested ? '2px 2px 0 var(--border-color)' : 'none',
                    }}
                  >
                    <span className="leading-tight">
                      <span className="hidden md:inline">{btn.rating}. </span>
                      {btn.label}
                    </span>
                    <span className="text-[11px] font-semibold opacity-85 mt-1">
                      {data.intervalPreviews?.[String(btn.rating)] ?? btn.desc}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}

      {/* Leave confirmation modal */}
      {leaveConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45"
          role="dialog"
          aria-modal="true"
          aria-label="暂时离开本轮抽查"
          onClick={() => {
            if (!leavingActionBusy) setLeaveConfirmOpen(false)
          }}
        >
          <div
            className="dt-panel w-full max-w-md p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h2 className="text-lg font-extrabold dt-heading">暂时离开本轮抽查？</h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                当前已完成 <b style={{ color: 'var(--text-primary)' }}>{data.completedCount} / {data.totalCount}</b> 题。
                选择「暂存并返回」会自动保留本轮进度和当前题目草稿，下次可随时从首页继续；选择「结束本轮」则会结束并清空本次队列。
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={leavingActionBusy}
                onClick={async () => {
                  try {
                    setLeavingActionBusy(true)
                    await abandonActiveSession(sessionId)
                    setLeaveConfirmOpen(false)
                    navigate(returnTarget.returnTo)
                  } finally {
                    setLeavingActionBusy(false)
                  }
                }}
                className="dt-btn-secondary px-3.5 py-2 text-xs font-bold"
                style={{ color: 'var(--danger)' }}
              >
                结束本轮
              </button>
              <button
                type="button"
                disabled={leavingActionBusy}
                onClick={async () => {
                  try {
                    setLeavingActionBusy(true)
                    await refreshActiveSession()
                    setLeaveConfirmOpen(false)
                    navigate(returnTarget.returnTo)
                  } finally {
                    setLeavingActionBusy(false)
                  }
                }}
                className="dt-btn-secondary px-3.5 py-2 text-xs font-bold"
              >
                暂存并返回
              </button>
              <button
                type="button"
                disabled={leavingActionBusy}
                onClick={() => setLeaveConfirmOpen(false)}
                className="dt-btn-primary px-4 py-2 text-xs font-bold"
              >
                继续做题
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
