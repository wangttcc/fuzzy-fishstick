import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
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
} from 'lucide-react'
import { api } from '../api/client'
import type { DeckSummary, StatsOverview, StudyPlanConfig } from '../types'
import { getModeLabel, getTodayPlanSummary, type TodayPlanTaskItem } from '../utils/studyPlan'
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
  const { setTodayCompleted, setDailyGoal, dailyGoal } = useCompanion()
  const { activeSession, refreshActiveSession, abandonActiveSession } = useStudyRuntime()
  const [overview, setOverview] = useState<StatsOverview | null>(null)
  const [decks, setDecks] = useState<DeckSummary[]>([])
  const [plan, setPlan] = useState<StudyPlanConfig | null>(null)
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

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
          const summary = getTodayPlanSummary(pl)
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
  const todayPlan = useMemo(() => (plan ? getTodayPlanSummary(plan) : null), [plan])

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

  async function handleTogglePlanTask(task: TodayPlanTaskItem) {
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
    } catch (e: any) {
      setError(e?.message ?? '更新任务状态失败')
    } finally {
      setTogglingTaskId(null)
    }
  }

  async function handleRunPlanTask(task: TodayPlanTaskItem) {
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
                className="px-2 py-0.5 text-[11px] font-bold shrink-0 whitespace-nowrap"
                style={{
                  backgroundColor:
                    todayPlan.countdownDays < 0 ? 'var(--danger-soft)' : 'var(--accent-soft)',
                  color: todayPlan.countdownDays < 0 ? 'var(--danger)' : 'var(--text-primary)',
                  border: '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                {todayPlan.countdownDays > 0
                  ? `距目标 ${todayPlan.countdownDays} 天`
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

      {/* Today Schedule Panel */}
      {plan?.enabled && todayPlan ? (
        <div className="dt-panel p-4 md:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4" style={{ color: 'var(--accent)' }} />
              <h2 className="text-base font-extrabold dt-heading">
                今日日程安排（{todayPlan.dayLabel}）
              </h2>
              {!todayPlan.isRestDay && todayPlan.totalTasksCount > 0 && (
                <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  已完成 {todayPlan.completedTasksCount}/{todayPlan.totalTasksCount}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => navigate('/plan')}
              className="text-xs font-semibold cursor-pointer dt-underline-hover"
              style={{ color: 'var(--accent)' }}
            >
              编辑日程 →
            </button>
          </div>

          {plan.goalTitle && (
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              当前目标：<b style={{ color: 'var(--text-primary)' }}>{plan.goalTitle}</b>
            </div>
          )}

          {todayPlan.isRestDay ? (
            <div className="dt-panel-alt p-4 text-xs flex flex-wrap items-center justify-between gap-2">
              <span style={{ color: 'var(--text-secondary)' }}>
                今天设为休息日，好好放松恢复精力；如果想加练，也可以直接点击上方「开始每日抽查」或「自由复习」。
              </span>
              <button
                type="button"
                onClick={() => navigate('/plan')}
                className="dt-btn-secondary px-3 py-1 text-xs"
              >
                调整日程
              </button>
            </div>
          ) : todayPlan.tasks.length === 0 ? (
            <div className="dt-panel-alt p-4 text-xs flex flex-wrap items-center justify-between gap-2">
              <span style={{ color: 'var(--text-secondary)' }}>
                今天还没有编排具体任务，按 FSRS 默认队列自由推进即可。
              </span>
              <button
                type="button"
                onClick={() => navigate('/plan')}
                className="dt-btn-secondary px-3 py-1 text-xs"
              >
                添加今日任务
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {todayPlan.tasks.map((task) => (
                <div
                  key={task.id}
                  className="dt-panel-alt p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  style={{ opacity: task.completed ? 0.72 : 1 }}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      disabled={togglingTaskId === task.id}
                      onClick={() => void handleTogglePlanTask(task)}
                      aria-label={task.completed ? '标记为未完成' : '标记为已完成'}
                      className="mt-0.5 w-5 h-5 rounded flex items-center justify-center shrink-0 cursor-pointer transition"
                      style={{
                        backgroundColor: task.completed ? 'var(--success)' : 'var(--bg-surface)',
                        color: '#fff',
                        border: '1.5px solid var(--border-color)',
                      }}
                    >
                      {task.completed && <Check className="w-3.5 h-3.5" />}
                    </button>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {task.timeSlot && (
                          <span
                            className="px-1.5 py-0.5 font-mono font-bold"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              border: '1px solid var(--border-color)',
                              borderRadius: 'var(--radius-btn)',
                            }}
                          >
                            {task.timeSlot}
                          </span>
                        )}
                        <span className={`font-bold text-sm ${task.completed ? 'line-through' : ''}`}>
                          {task.title}
                        </span>
                        <span
                          className="px-1.5 py-0.5 font-semibold"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            border: '1px solid var(--border-color)',
                            borderRadius: 'var(--radius-btn)',
                          }}
                        >
                          {getModeLabel(task.mode)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
                        <span>{task.deckId ? (deckNameMap.get(task.deckId) ?? '已删除卡组') : '全部卡组'}</span>
                        <span>· {task.targetCount} 题</span>
                        <span>· {task.durationMinutes} 分钟</span>
                        {task.note && <span>· {task.note}</span>}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRunPlanTask(task)}
                    className="dt-btn-primary px-3 py-1.5 text-xs shrink-0"
                  >
                    去执行
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="dt-panel p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2" style={{ color: 'var(--text-secondary)' }}>
            <CalendarDays className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
            <span>想自己安排周一到周日的复习科目、目标题量和倒计时？开启自定义学习计划即可。</span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/plan')}
            className="dt-btn-secondary px-3 py-1.5 text-xs font-bold shrink-0"
          >
            去设置计划 →
          </button>
        </div>
      )}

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
                  <div>
                    <b style={{ color: 'var(--text-primary)' }}>{d.totalCount}</b> 条
                    {d.dueCount > 0 ? (
                      <span style={{ color: 'var(--warn)' }}> · {d.dueCount} 待复习</span>
                    ) : d.newCount > 0 ? (
                      <span style={{ color: 'var(--accent)' }}> · {d.newCount} 新卡</span>
                    ) : null}
                  </div>
                  <div className="text-[11px] mt-0.5 opacity-80">
                    新卡上限 {d.dailyNewLimit}/日
                  </div>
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
