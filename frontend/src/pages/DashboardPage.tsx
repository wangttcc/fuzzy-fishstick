import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Flame,
  Clock,
  Sparkles,
  CheckCircle2,
  Play,
  MessageSquare,
  BookOpen,
  AlertTriangle,
  Upload,
  CalendarDays,
  Check,
  Plus,
  Trash2,
  ArrowRight,
} from 'lucide-react'
import { api } from '../api/client'
import type { DeckSummary, StatsOverview, StudyPlanConfig, StudyPlanMode } from '../types'
import {
  PLAN_MODE_OPTIONS,
  getDateKeyWithOffset,
  getDayPlanSummary,
  getLocalDateKey,
  getModeLabel,
  notifyStudyPlanUpdated,
  type DayPlanTaskItem,
} from '../utils/studyPlan'
import { Heatmap } from '../components/Heatmap'
import { WhaleProgressBar } from '../components/WhaleProgressBar'
import { useCompanion } from '../context/CompanionContext'
import { useStudyRuntime } from '../context/StudyRuntimeContext'
import { saveStudyReturnTarget, setActiveStudySessionId } from '../utils/studyNav'

const moduleLabel: Record<string, string> = {
  vocab: '英语单词',
  java_qa: 'Java 八股',
  csharp_qa: 'C# / .NET',
  algorithm: '算法题',
  custom_generic: '自定义',
}

export function DashboardPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { setTodayCompleted, setDailyGoal, dailyGoal } = useCompanion()
  const { activeSession, refreshActiveSession, abandonActiveSession } = useStudyRuntime()
  const [overview, setOverview] = useState<StatsOverview | null>(null)
  const [decks, setDecks] = useState<DeckSummary[]>([])
  const [plan, setPlan] = useState<StudyPlanConfig | null>(null)
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null)
  const [planTab, setPlanTab] = useState<'today' | 'tomorrow'>(() =>
    searchParams.get('tab') === 'tomorrow' ? 'tomorrow' : 'today'
  )
  const [showAddForm, setShowAddForm] = useState(false)
  const [showMoreFields, setShowMoreFields] = useState(false)
  const [quickTitle, setQuickTitle] = useState('')
  const [quickTime, setQuickTime] = useState('')
  const [quickDeckId, setQuickDeckId] = useState('')
  const [quickMode, setQuickMode] = useState<StudyPlanMode>('Daily')
  const [quickCount, setQuickCount] = useState('10')
  const [quickNote, setQuickNote] = useState('')
  const [planActionMsg, setPlanActionMsg] = useState('')
  const [planBusy, setPlanBusy] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (searchParams.get('tab') === 'tomorrow') {
      setPlanTab('tomorrow')
    }
  }, [searchParams])

  useEffect(() => {
    void refreshActiveSession()
    Promise.all([
      api.getOverview(),
      api.getDecks(),
      api.getSettings(),
      api.getStudyPlan().catch(() => null),
    ])
      .then(([ov, dk, st, pl]) => {
        setOverview(ov)
        setDecks(dk)
        setPlan(pl)
        setTodayCompleted(ov.completedToday)
        if (pl?.enabled) {
          const summary = getDayPlanSummary(pl, getLocalDateKey())
          if (!summary.isRestDay && summary.effectiveTargetCount > 0) {
            setDailyGoal(summary.effectiveTargetCount)
            return
          }
        }
        if (st?.preferences?.dailyNewLimit) setDailyGoal(st.preferences.dailyNewLimit)
      })
      .catch((e) => setError(e.message))
  }, [setTodayCompleted, setDailyGoal, refreshActiveSession])

  const deckNameMap = useMemo(() => new Map(decks.map((d) => [d.id, d.name])), [decks])
  const todayKey = getLocalDateKey()
  const tomorrowKey = getDateKeyWithOffset(1)
  const todayPlan = useMemo(() => (plan ? getDayPlanSummary(plan, todayKey) : null), [plan, todayKey])
  const tomorrowPlan = useMemo(() => (plan ? getDayPlanSummary(plan, tomorrowKey) : null), [plan, tomorrowKey])

  function resumeSession(id: string) {
    const returnState = { returnTo: '/', returnLabel: '返回学习计划' }
    saveStudyReturnTarget(id, returnState)
    setActiveStudySessionId(id)
    navigate(`/study/${id}`, { state: returnState })
  }

  async function startSession(
    mode: string,
    deckId?: string,
    updateFsrs = true,
    opts?: { limit?: number; mistakesOnly?: boolean }
  ) {
    // Smart resume: do not overwrite an unfinished session of the same mode & deck
    if (
      activeSession &&
      !opts?.mistakesOnly &&
      activeSession.mode === mode &&
      (activeSession.deckId ?? undefined) === (deckId ?? undefined)
    ) {
      resumeSession(activeSession.id)
      return
    }
    try {
      setBusy(true)
      setError('')
      const res = await api.createSession({
        mode,
        deckId,
        updateFsrs,
        limit: opts?.limit,
        mistakesOnly: opts?.mistakesOnly,
      })
      const returnState = { returnTo: '/', returnLabel: '返回学习计划' }
      saveStudyReturnTarget(res.id, returnState)
      setActiveStudySessionId(res.id)
      void refreshActiveSession()
      navigate(`/study/${res.id}`, { state: returnState })
    } catch (e: any) {
      setError(e.message ?? '创建会话失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleTogglePlanTask(task: DayPlanTaskItem) {
    if (!plan || !todayPlan || togglingTaskId) return
    try {
      setTogglingTaskId(task.id)
      setError('')
      const updated = await api.toggleStudyPlanTask({
        date: todayPlan.date,
        taskId: task.id,
        completed: !task.completed,
      })
      setPlan(updated)
      notifyStudyPlanUpdated()
    } catch (e: any) {
      setError(e?.message ?? '更新任务状态失败')
    } finally {
      setTogglingTaskId(null)
    }
  }

  async function handleAddQuickDateTask(targetDate: string) {
    const title = quickTitle.trim()
    if (!title) {
      setError('请输入任务名称')
      return
    }
    try {
      setPlanBusy(true)
      setError('')
      setPlanActionMsg('')
      const updated = await api.addStudyPlanDateTask({
        date: targetDate,
        task: {
          title,
          timeSlot: quickTime.trim(),
          durationMinutes: 20,
          deckId: quickDeckId || null,
          mode: quickMode,
          targetCount: Math.min(200, Math.max(1, Math.round(Number(quickCount) || 10))),
          note: quickNote.trim(),
        },
      })
      setPlan(updated)
      notifyStudyPlanUpdated()
      setQuickTitle('')
      setQuickTime('')
      setQuickNote('')
      setShowAddForm(false)
      setShowMoreFields(false)
      setPlanActionMsg(targetDate === tomorrowKey ? '已添加到明日计划' : '已添加到今日待学')
      window.setTimeout(() => setPlanActionMsg(''), 2500)
    } catch (e: any) {
      setError(e?.message ?? '添加任务失败')
    } finally {
      setPlanBusy(false)
    }
  }

  async function handleRemoveDateTask(targetDate: string, taskId: string) {
    try {
      setPlanBusy(true)
      setError('')
      const updated = await api.removeStudyPlanDateTask(targetDate, taskId)
      setPlan(updated)
      notifyStudyPlanUpdated()
    } catch (e: any) {
      setError(e?.message ?? '删除任务失败')
    } finally {
      setPlanBusy(false)
    }
  }

  async function handleCarryOverToTomorrow() {
    try {
      setPlanBusy(true)
      setError('')
      setPlanActionMsg('')
      const res = await api.carryOverStudyPlanTasks({ fromDate: todayKey, toDate: tomorrowKey })
      setPlan(res.plan)
      notifyStudyPlanUpdated()
      setPlanActionMsg(
        res.addedCount > 0
          ? `已顺延 ${res.addedCount} 项未完成任务到明天`
          : '今日未完成任务均已在明日计划中（无需重复顺延）'
      )
      window.setTimeout(() => setPlanActionMsg(''), 3000)
    } catch (e: any) {
      setError(e?.message ?? '顺延任务失败')
    } finally {
      setPlanBusy(false)
    }
  }

  async function handleRunPlanTask(task: DayPlanTaskItem) {
    if (task.mode === 'Review') {
      const target = task.deckId ? `/review?deckId=${encodeURIComponent(task.deckId)}` : '/review'
      navigate(target, { state: { returnTo: '/', returnLabel: '返回学习计划' } })
      return
    }
    if (task.mode === 'Mistakes') {
      await startSession('Cram', task.deckId ?? undefined, true, {
        limit: task.targetCount,
        mistakesOnly: true,
      })
      return
    }
    await startSession(task.mode, task.deckId ?? undefined, true, { limit: task.targetCount })
  }

  const effectiveProgressMax =
    plan?.enabled && todayPlan && !todayPlan.isRestDay
      ? Math.max(todayPlan.effectiveTargetCount, overview?.dueToday ?? 0, 1)
      : Math.max(dailyGoal, overview?.dueToday ?? 0, 1)

  return (
    <div className="space-y-5">
      {/* Header panel */}
      <div className="dt-panel p-4 md:p-5 dt-screentone space-y-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h1 className="text-xl md:text-2xl font-extrabold dt-heading">
              {plan?.enabled && plan.planName ? plan.planName : '今日学习计划'}
            </h1>
            {plan?.enabled && todayPlan?.countdownDays !== null && todayPlan?.countdownDays !== undefined && (
              <span
                className="px-2 py-0.5 text-xs font-semibold shrink-0 whitespace-nowrap"
                style={{
                  backgroundColor:
                    todayPlan.countdownDays < 0 ? 'var(--danger-soft)' : 'var(--accent-soft)',
                  color: todayPlan.countdownDays < 0 ? 'var(--danger)' : 'var(--accent)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                {todayPlan.countdownDays > 0
                  ? `剩 ${todayPlan.countdownDays} 天`
                  : todayPlan.countdownDays === 0
                  ? '今日截止'
                  : `超期 ${Math.abs(todayPlan.countdownDays)} 天`}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => startSession('Daily')}
              className="dt-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs md:text-sm whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4" />
              开始每日抽查
            </button>
            <button
              type="button"
              onClick={() => navigate('/plan')}
              className="dt-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs md:text-sm whitespace-nowrap shrink-0"
            >
              <CalendarDays className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              自定义日程
            </button>
            <button
              type="button"
              onClick={() => navigate('/review')}
              className="dt-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs md:text-sm whitespace-nowrap shrink-0"
            >
              <BookOpen className="w-4 h-4" />
              自由复习
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => startSession('Interview')}
              className="dt-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs md:text-sm whitespace-nowrap shrink-0"
            >
              <MessageSquare className="w-4 h-4" />
              模拟面试
            </button>
            <button
              type="button"
              onClick={() => navigate('/import')}
              className="dt-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs md:text-sm whitespace-nowrap shrink-0"
            >
              <Upload className="w-4 h-4" />
              上传文档
            </button>
          </div>
        </div>

        <WhaleProgressBar
          label={plan?.enabled && todayPlan?.isRestDay ? '今日休息日 · 自由加练' : '今日专注进度'}
          value={overview?.completedToday ?? 0}
          max={effectiveProgressMax}
        />
      </div>

      {error && (
        <div className="dt-panel p-3 text-sm" style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}>
          {error}
        </div>
      )}

      {/* Active unfinished session resume banner */}
      {activeSession && (
        <div
          className="dt-panel p-4 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--accent)',
          }}
        >
          <div className="space-y-0.5 min-w-0">
            <div className="font-extrabold text-sm dt-heading">
              你有进行中的抽查（{getModeLabel(activeSession.mode)}
              {activeSession.deckName ? ` · ${activeSession.deckName}` : ''}）
            </div>
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              已完成 <b style={{ color: 'var(--text-primary)' }}>{activeSession.completedCount}</b> / {activeSession.totalCount} 题，当前题草稿已自动保留。
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void abandonActiveSession(activeSession.id)}
              className="dt-btn-secondary px-3 py-1.5 text-xs font-bold"
              style={{ color: 'var(--danger)' }}
            >
              放弃本轮
            </button>
            <button
              type="button"
              onClick={() => resumeSession(activeSession.id)}
              className="dt-btn-primary px-4 py-1.5 text-xs font-bold"
            >
              继续抽查 →
            </button>
          </div>
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {[
          { label: '今日待复习', value: overview?.dueToday ?? 0, icon: Clock },
          { label: '待学习新卡', value: overview?.newTotal ?? 0, icon: BookOpen },
          { label: '今日已完成', value: overview?.completedToday ?? 0, icon: CheckCircle2 },
          { label: '连续打卡(天)', value: overview?.streakDays ?? 0, icon: Flame },
        ].map(({ label, value, icon: Icon }) => (
          <div key={label} className="dt-panel p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
              <Icon className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              {label}
            </div>
            <div className="text-3xl font-extrabold dt-heading mt-2 tabular-nums">{value}</div>
          </div>
        ))}
      </div>

      {/* Today / Tomorrow Schedule Panel */}
      <div className="dt-panel p-4 md:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b" style={{ borderColor: 'var(--border-color)' }}>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPlanTab('today')
                setShowAddForm(false)
                if (searchParams.get('tab')) setSearchParams({})
              }}
              className="px-3 py-1 text-xs font-bold cursor-pointer transition inline-flex items-center gap-1.5 whitespace-nowrap"
              style={{
                backgroundColor: planTab === 'today' ? 'var(--accent-soft)' : 'transparent',
                color: planTab === 'today' ? 'var(--text-primary)' : 'var(--text-secondary)',
                borderRadius: 'var(--radius-btn)',
              }}
            >
              <CalendarDays className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
              今日待学
              {plan?.enabled && todayPlan && todayPlan.unfinishedCount > 0 && (
                <span
                  className="px-1.5 text-[10px] font-bold rounded-full"
                  style={{
                    backgroundColor: todayPlan.overdueCount > 0 ? 'var(--danger)' : 'var(--accent)',
                    color: '#fff',
                  }}
                >
                  {todayPlan.unfinishedCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setPlanTab('tomorrow')
                setShowAddForm(false)
                setSearchParams({ tab: 'tomorrow' })
              }}
              className="px-3 py-1 text-xs font-bold cursor-pointer transition inline-flex items-center gap-1.5 whitespace-nowrap"
              style={{
                backgroundColor: planTab === 'tomorrow' ? 'var(--accent-soft)' : 'transparent',
                color: planTab === 'tomorrow' ? 'var(--text-primary)' : 'var(--text-secondary)',
                borderRadius: 'var(--radius-btn)',
              }}
            >
              明日计划 · {tomorrowKey.slice(5)}
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate('/plan')}
            className="text-xs font-semibold cursor-pointer dt-underline-hover whitespace-nowrap"
            style={{ color: 'var(--text-secondary)' }}
          >
            完整日程 →
          </button>
        </div>

        {planActionMsg && (
          <div className="text-xs font-semibold px-1" style={{ color: 'var(--success)' }}>
            {planActionMsg}
          </div>
        )}

        {planTab === 'today' ? (
          <div className="space-y-2">
            {!plan?.enabled || !todayPlan || todayPlan.tasks.length === 0 ? (
              <div className="py-4 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                {todayPlan?.isRestDay ? '今天休息日，好好调整状态' : '今天暂无日程任务'}
              </div>
            ) : (
              <div className="dt-divider">
                {todayPlan.tasks.map((task) => (
                  <div
                    key={`${task.source}-${task.id}`}
                    className="py-2.5 flex items-center justify-between gap-3"
                    style={{ opacity: task.completed ? 0.6 : 1 }}
                    title={task.note || undefined}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        disabled={togglingTaskId === task.id}
                        onClick={() => void handleTogglePlanTask(task)}
                        aria-label={task.completed ? '标记为未完成' : '标记为已完成'}
                        className="mt-0.5 w-4 h-4 rounded flex items-center justify-center shrink-0 cursor-pointer transition"
                        style={{
                          backgroundColor: task.completed ? 'var(--success)' : 'transparent',
                          color: '#fff',
                          border: '1.5px solid var(--border-color)',
                        }}
                      >
                        {task.completed && <Check className="w-3 h-3" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`font-semibold text-sm truncate ${task.completed ? 'line-through' : ''}`}>
                            {task.title}
                          </span>
                          {task.isOverdue && (
                            <span className="text-[11px] font-bold shrink-0" style={{ color: 'var(--danger)' }}>
                              已过点
                            </span>
                          )}
                        </div>
                        <div className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                          {task.deckId ? (deckNameMap.get(task.deckId) ?? '全部卡组') : '全部卡组'} · {task.targetCount} 题
                          {task.timeSlot ? ` · ${task.timeSlot}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {task.source === 'date' && (
                        <button
                          type="button"
                          disabled={planBusy}
                          onClick={() => void handleRemoveDateTask(todayKey, task.id)}
                          className="p-1.5 cursor-pointer opacity-60 hover:opacity-100"
                          style={{ color: 'var(--danger)' }}
                          title="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRunPlanTask(task)}
                        className="dt-btn-primary px-3 py-1 text-xs"
                      >
                        去学
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {!tomorrowPlan || tomorrowPlan.tasks.length === 0 ? (
              <div className="py-4 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
                明天暂无任务
              </div>
            ) : (
              <div className="dt-divider">
                {tomorrowPlan.tasks.map((task) => (
                  <div
                    key={`${task.source}-${task.id}`}
                    className="py-2.5 flex items-center justify-between gap-3"
                    title={task.note || undefined}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-sm truncate">{task.title}</div>
                      <div className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                        {task.deckId ? (deckNameMap.get(task.deckId) ?? '全部卡组') : '全部卡组'} · {task.targetCount} 题
                        {task.timeSlot ? ` · ${task.timeSlot}` : ''}
                      </div>
                    </div>
                    {task.source === 'date' && (
                      <button
                        type="button"
                        disabled={planBusy}
                        onClick={() => void handleRemoveDateTask(tomorrowKey, task.id)}
                        className="p-1.5 cursor-pointer opacity-60 hover:opacity-100 shrink-0"
                        style={{ color: 'var(--danger)' }}
                        title="删除"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => {
              setShowAddForm((v) => !v)
              setShowMoreFields(false)
            }}
            className="text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            style={{ color: 'var(--accent)' }}
          >
            <Plus className="w-3.5 h-3.5" />
            {showAddForm ? '收起' : planTab === 'tomorrow' ? '添加明日任务' : '添加今日任务'}
          </button>

          {todayPlan && todayPlan.unfinishedCount > 0 && (
            <button
              type="button"
              disabled={planBusy}
              onClick={() => void handleCarryOverToTomorrow()}
              className="text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              顺延未完成到明天 ({todayPlan.unfinishedCount})
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Collapsible compact add form */}
        {showAddForm && (
          <div className="pt-2 space-y-2 text-xs border-t" style={{ borderColor: 'var(--border-color)' }}>
            <div className="grid sm:grid-cols-12 gap-2 items-center">
              <input
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="任务名称"
                className="dt-input sm:col-span-5 px-3 py-1.5"
              />
              <select
                value={quickDeckId}
                onChange={(e) => setQuickDeckId(e.target.value)}
                className="dt-input sm:col-span-4 px-2 py-1.5"
              >
                <option value="">全部卡组</option>
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <div className="sm:col-span-3 flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={quickCount}
                  onChange={(e) => setQuickCount(e.target.value)}
                  className="dt-input flex-1 min-w-0 px-2 py-1.5"
                  aria-label="题数"
                />
                <span style={{ color: 'var(--text-secondary)' }}>题</span>
              </div>
            </div>

            {showMoreFields && (
              <div className="grid sm:grid-cols-3 gap-2">
                <input
                  type="time"
                  value={quickTime}
                  onChange={(e) => setQuickTime(e.target.value)}
                  className="dt-input px-2.5 py-1.5"
                  aria-label="提醒时间"
                />
                <select
                  value={quickMode}
                  onChange={(e) => setQuickMode(e.target.value as StudyPlanMode)}
                  className="dt-input px-2 py-1.5"
                >
                  {PLAN_MODE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <input
                  value={quickNote}
                  onChange={(e) => setQuickNote(e.target.value)}
                  placeholder="备注"
                  className="dt-input px-3 py-1.5"
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowMoreFields((v) => !v)}
                className="text-[11px] cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                {showMoreFields ? '隐藏时间/模式' : '时间 / 模式（可选）'}
              </button>
              <button
                type="button"
                disabled={planBusy}
                onClick={() => void handleAddQuickDateTask(planTab === 'tomorrow' ? tomorrowKey : todayKey)}
                className="dt-btn-primary px-4 py-1.5 text-xs font-bold"
              >
                {planBusy ? '保存中...' : '保存'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Decks */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold dt-heading dt-page-title flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            学科卡组
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={() => startSession('Feynman')}
            className="text-xs font-semibold dt-underline-hover dt-page-subtitle cursor-pointer"
          >
            切换到费曼讲解模式 →
          </button>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          {decks.map((d) => (
            <div key={d.id} className="dt-panel p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-base dt-heading">{d.name}</h3>
                  <span
                    className="px-2 py-0.5 text-[11px] font-bold shrink-0"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--text-primary)',
                      border: '1.5px solid var(--border-color)',
                      borderRadius: 'var(--radius-btn)',
                    }}
                  >
                    {moduleLabel[d.moduleType] ?? '自定义'}
                  </span>
                </div>
                {d.description && (
                  <p className="text-xs leading-relaxed line-clamp-1" style={{ color: 'var(--text-secondary)' }}>
                    {d.description}
                  </p>
                )}
              </div>

              <div
                className="flex items-center justify-between pt-3 border-t gap-2"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <div className="text-xs min-w-0" style={{ color: 'var(--text-secondary)' }}>
                  <b style={{ color: 'var(--text-primary)' }}>{d.totalCount}</b> 条
                  {d.dueCount > 0 ? (
                    <span style={{ color: 'var(--warn)' }}> · {d.dueCount} 待复习</span>
                  ) : d.newCount > 0 ? (
                    <span style={{ color: 'var(--accent)' }}> · {d.newCount} 新卡</span>
                  ) : null}
                </div>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={d.totalCount === 0}
                    onClick={() =>
                      navigate(`/review?deckId=${encodeURIComponent(d.id)}`, {
                        state: { returnTo: '/', returnLabel: '返回学习计划' },
                      })
                    }
                    className="dt-btn-secondary px-2.5 py-1 text-xs"
                  >
                    复习
                  </button>
                  <button
                    type="button"
                    disabled={busy || d.totalCount === 0}
                    onClick={() => startSession('Daily', d.id)}
                    className="dt-btn-primary px-3 py-1 text-xs"
                  >
                    抽查
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Heatmap + weak tags */}
      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 dt-panel p-5">
          <h2 className="text-base font-extrabold dt-heading mb-4">学习热力图</h2>
          {overview ? <Heatmap data={overview.heatmap} /> : <div className="text-sm opacity-60">加载中...</div>}
        </div>
        <div className="dt-panel p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-extrabold dt-heading">薄弱标签</h2>
            <AlertTriangle className="w-4 h-4" style={{ color: 'var(--warn)' }} />
          </div>
          {overview && overview.weakTags.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {overview.weakTags.map((t) => (
                <button
                  key={t.tag}
                  type="button"
                  onClick={() => navigate(`/mistakes?tag=${encodeURIComponent(t.tag)}`)}
                  title={`查看「#${t.tag}」相关错题`}
                  className="px-2.5 py-1 text-xs font-bold cursor-pointer transition hover:-translate-y-0.5 hover:opacity-90"
                  style={{
                    backgroundColor: 'var(--danger-soft)',
                    color: 'var(--danger)',
                    border: '1.5px solid var(--border-color)',
                    borderRadius: 'var(--radius-btn)',
                  }}
                >
                  #{t.tag} ({t.count})
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              暂无薄弱标签，开始抽查后将自动统计高遗忘知识点。
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
