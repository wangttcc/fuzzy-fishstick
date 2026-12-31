import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Clock,
  Copy,
  Plus,
  Save,
  Sparkles,
  Trash2,
  ArrowUp,
  ArrowDown,
  Pencil,
  X,
  Bell,
} from 'lucide-react'
import { api } from '../api/client'
import type { DeckSummary, StudyPlanConfig, StudyPlanMode, StudyScheduleTask } from '../types'
import {
  DAY_LABELS,
  DEFAULT_REMINDER_SETTINGS,
  PLAN_MODE_OPTIONS,
  buildTemplatePlan,
  createDefaultStudyPlan,
  getDateKeyWithOffset,
  getDayPlanSummary,
  getIsoDayOfWeek,
  getLocalDateKey,
  getModeLabel,
  getTodayPlanSummary,
  notifyStudyPlanUpdated,
} from '../utils/studyPlan'
import { useCompanion } from '../context/CompanionContext'
import { useReminder } from '../context/ReminderContext'

interface TaskDraft {
  id?: string
  title: string
  timeSlot: string
  durationMinutes: string
  deckId: string
  mode: StudyPlanMode
  targetCount: string
  note: string
}

function emptyTaskDraft(): TaskDraft {
  return {
    title: '',
    timeSlot: '',
    durationMinutes: '20',
    deckId: '',
    mode: 'Daily',
    targetCount: '10',
    note: '',
  }
}

export function StudyPlanPage() {
  const navigate = useNavigate()
  const { setDailyGoal } = useCompanion()
  const { triggerTestReminder } = useReminder()
  const [plan, setPlan] = useState<StudyPlanConfig>(createDefaultStudyPlan)
  const [decks, setDecks] = useState<DeckSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [selectedDay, setSelectedDay] = useState<number>(() => getIsoDayOfWeek())
  const [taskDraft, setTaskDraft] = useState<TaskDraft>(emptyTaskDraft)
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null)
  const [specificDate, setSpecificDate] = useState<string>(() => getDateKeyWithOffset(1))
  const [dateTaskTitle, setDateTaskTitle] = useState('')
  const [dateTaskTime, setDateTaskTime] = useState('')
  const [dateTaskDeckId, setDateTaskDeckId] = useState('')
  const [dateTaskMode, setDateTaskMode] = useState<StudyPlanMode>('Daily')
  const [dateTaskCount, setDateTaskCount] = useState('10')
  const [dateTaskBusy, setDateTaskBusy] = useState(false)
  const [savedMsg, setSavedMsg] = useState('')
  const [error, setError] = useState('')

  const todayIso = useMemo(() => getIsoDayOfWeek(), [])
  const todayKey = useMemo(() => getLocalDateKey(), [])
  const tomorrowKey = useMemo(() => getDateKeyWithOffset(1), [])
  const dayAfterKey = useMemo(() => getDateKeyWithOffset(2), [])

  useEffect(() => {
    Promise.all([api.getStudyPlan(), api.getDecks()])
      .then(([p, dk]) => {
        setPlan(p)
        setDecks(dk)
        setDirty(false)
      })
      .catch((e: any) => setError(e?.message ?? '加载学习计划失败'))
      .finally(() => setLoading(false))
  }, [])

  const deckNameMap = useMemo(() => new Map(decks.map((d) => [d.id, d.name])), [decks])
  const todaySummary = useMemo(() => getTodayPlanSummary(plan), [plan])

  const currentDay = useMemo(
    () =>
      plan.weeklySchedule.find((d) => d.dayOfWeek === selectedDay) ?? {
        dayOfWeek: selectedDay,
        isRestDay: false,
        dailyTargetCount: null,
        tasks: [],
      },
    [plan, selectedDay]
  )

  function patchPlan(updater: (prev: StudyPlanConfig) => StudyPlanConfig) {
    setPlan((prev) => updater(prev))
    setDirty(true)
    setSavedMsg('')
  }

  function patchDay(dayOfWeek: number, updater: (day: StudyPlanConfig['weeklySchedule'][number]) => StudyPlanConfig['weeklySchedule'][number]) {
    patchPlan((prev) => ({
      ...prev,
      weeklySchedule: prev.weeklySchedule.map((d) => (d.dayOfWeek === dayOfWeek ? updater(d) : d)),
    }))
  }

  function handleApplyTemplate(templateId: 'weekday-focus' | 'balanced-daily' | 'clear') {
    if (templateId === 'clear' && !confirm('确定清空周一至周日的所有日程任务吗？（需点击保存才会生效）')) {
      return
    }
    const next = buildTemplatePlan(templateId, decks, plan)
    setPlan(next)
    setEditingTaskId(null)
    setTaskDraft(emptyTaskDraft())
    setDirty(true)
    setSavedMsg(templateId === 'clear' ? '已清空日程，记得保存' : '已套用模板，点击「保存计划」生效')
  }

  function handleSubmitTask() {
    const title = taskDraft.title.trim()
    if (!title) {
      setError('请填写任务名称')
      return
    }
    setError('')
    const duration = Math.min(240, Math.max(5, Math.round(Number(taskDraft.durationMinutes) || 20)))
    const targetCount = Math.min(200, Math.max(1, Math.round(Number(taskDraft.targetCount) || 10)))

    const task: StudyScheduleTask = {
      id: editingTaskId ?? Math.random().toString(36).slice(2, 12),
      title,
      timeSlot: taskDraft.timeSlot.trim(),
      durationMinutes: duration,
      deckId: taskDraft.deckId || null,
      mode: taskDraft.mode,
      targetCount,
      note: taskDraft.note.trim(),
    }

    patchDay(selectedDay, (day) => {
      if (editingTaskId) {
        return { ...day, isRestDay: false, tasks: day.tasks.map((t) => (t.id === editingTaskId ? task : t)) }
      }
      return { ...day, isRestDay: false, tasks: [...day.tasks, task] }
    })

    setEditingTaskId(null)
    setTaskDraft(emptyTaskDraft())
  }

  function handleEditTask(task: StudyScheduleTask) {
    setEditingTaskId(task.id)
    setTaskDraft({
      id: task.id,
      title: task.title,
      timeSlot: task.timeSlot,
      durationMinutes: String(task.durationMinutes),
      deckId: task.deckId ?? '',
      mode: task.mode,
      targetCount: String(task.targetCount),
      note: task.note,
    })
  }

  function handleDeleteTask(taskId: string) {
    if (editingTaskId === taskId) {
      setEditingTaskId(null)
      setTaskDraft(emptyTaskDraft())
    }
    patchDay(selectedDay, (day) => ({
      ...day,
      tasks: day.tasks.filter((t) => t.id !== taskId),
    }))
  }

  function handleMoveTask(index: number, delta: -1 | 1) {
    patchDay(selectedDay, (day) => {
      const targetIdx = index + delta
      if (targetIdx < 0 || targetIdx >= day.tasks.length) return day
      const tasks = [...day.tasks]
      const [moved] = tasks.splice(index, 1)
      tasks.splice(targetIdx, 0, moved)
      return { ...day, tasks }
    })
  }

  function handleCopyDay(scope: 'weekdays' | 'all') {
    const label = scope === 'weekdays' ? '全部工作日（周一~周五）' : '本周每天（周一~周日）'
    if (!confirm(`确定将「${DAY_LABELS[selectedDay]}」的任务和目标复制到${label}吗？`)) return
    const source = currentDay
    patchPlan((prev) => ({
      ...prev,
      weeklySchedule: prev.weeklySchedule.map((d) => {
        if (d.dayOfWeek === source.dayOfWeek) return d
        if (scope === 'weekdays' && d.dayOfWeek > 5) return d
        return {
          ...d,
          isRestDay: source.isRestDay,
          dailyTargetCount: source.dailyTargetCount,
          tasks: source.tasks.map((t) => ({
            ...t,
            id: Math.random().toString(36).slice(2, 12),
          })),
        }
      }),
    }))
    setSavedMsg(`已复制到${label}，记得点击保存`)
  }

  async function handleSave() {
    setError('')
    setSavedMsg('')
    try {
      setSaving(true)
      const saved = await api.saveStudyPlan(plan)
      setPlan(saved)
      setDirty(false)
      notifyStudyPlanUpdated()
      if (saved.enabled) {
        const nextSummary = getTodayPlanSummary(saved)
        if (!nextSummary.isRestDay && nextSummary.effectiveTargetCount > 0) {
          setDailyGoal(nextSummary.effectiveTargetCount)
        }
      }
      setSavedMsg('学习计划与日程已保存')
      window.setTimeout(() => setSavedMsg(''), 3000)
    } catch (e: any) {
      setError(e?.message ?? '保存学习计划失败')
    } finally {
      setSaving(false)
    }
  }

  async function handleAddSpecificDateTask() {
    const title = dateTaskTitle.trim()
    if (!title) {
      setError('请填写指定日期任务名称')
      return
    }
    try {
      setDateTaskBusy(true)
      setError('')
      const updated = await api.addStudyPlanDateTask({
        date: specificDate,
        task: {
          title,
          timeSlot: dateTaskTime.trim(),
          durationMinutes: 20,
          deckId: dateTaskDeckId || null,
          mode: dateTaskMode,
          targetCount: Math.min(200, Math.max(1, Math.round(Number(dateTaskCount) || 10))),
          note: '',
        },
      })
      setPlan(updated)
      notifyStudyPlanUpdated()
      setDateTaskTitle('')
      setDateTaskTime('')
      setSavedMsg(`已添加到 ${specificDate} 学习日程`)
      window.setTimeout(() => setSavedMsg(''), 2500)
    } catch (e: any) {
      setError(e?.message ?? '添加指定日期任务失败')
    } finally {
      setDateTaskBusy(false)
    }
  }

  async function handleRemoveSpecificDateTask(taskId: string) {
    try {
      setDateTaskBusy(true)
      setError('')
      const updated = await api.removeStudyPlanDateTask(specificDate, taskId)
      setPlan(updated)
      notifyStudyPlanUpdated()
    } catch (e: any) {
      setError(e?.message ?? '删除任务失败')
    } finally {
      setDateTaskBusy(false)
    }
  }

  const reminderCfg = plan.reminder ?? DEFAULT_REMINDER_SETTINGS
  const specificDateSummary = useMemo(
    () => getDayPlanSummary(plan, specificDate),
    [plan, specificDate]
  )

  if (loading) {
    return (
      <div className="py-12 text-center text-sm" style={{ color: 'var(--text-muted-on-app)' }}>
        加载学习计划中...
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="dt-panel p-4 md:p-5 dt-screentone space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="dt-btn-secondary p-2 shrink-0"
              title="返回学习计划首页"
              aria-label="返回首页"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg md:text-xl font-extrabold dt-heading flex items-center gap-1.5">
                <CalendarDays className="w-5 h-5 shrink-0" style={{ color: 'var(--accent)' }} />
                自定义学习计划与日程
              </h1>
              <p className="text-xs mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                自由安排周一至周日的学习任务、每日目标与阶段倒计时
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-bold cursor-pointer select-none"
              style={{
                backgroundColor: plan.enabled ? 'var(--accent-soft)' : 'var(--bg-surface)',
                border: '1.5px solid var(--border-color)',
                borderRadius: 'var(--radius-btn)',
              }}
            >
              <input
                type="checkbox"
                checked={plan.enabled}
                onChange={(e) => patchPlan((prev) => ({ ...prev, enabled: e.target.checked }))}
                className="accent-current w-4 h-4"
              />
              {plan.enabled ? '已启用计划' : '未启用'}
            </label>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="dt-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs md:text-sm disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? '保存中...' : dirty ? '保存计划 *' : '保存计划'}
            </button>
          </div>
        </div>

        {(error || savedMsg) && (
          <div
            className="px-3 py-2 text-xs font-semibold"
            style={{
              backgroundColor: error ? 'var(--danger-soft)' : 'var(--success-soft)',
              color: error ? 'var(--danger)' : 'var(--success)',
              border: '1.5px solid var(--border-color)',
              borderRadius: 'var(--radius-btn)',
            }}
          >
            {error || savedMsg}
          </div>
        )}
      </div>

      {/* Templates */}
      <div className="dt-panel p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div className="text-xs font-bold flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
          <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          快捷模板（根据现有卡组自动填充）
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleApplyTemplate('weekday-focus')}
            className="dt-btn-secondary px-3 py-1.5 text-xs"
          >
            工作日强化 + 周末复盘
          </button>
          <button
            type="button"
            onClick={() => handleApplyTemplate('balanced-daily')}
            className="dt-btn-secondary px-3 py-1.5 text-xs"
          >
            每日均衡全科
          </button>
          <button
            type="button"
            onClick={() => handleApplyTemplate('clear')}
            className="dt-btn-secondary px-3 py-1.5 text-xs"
            style={{ color: 'var(--danger)' }}
          >
            清空日程
          </button>
        </div>
      </div>

      {/* Goal & baseline */}
      <div className="dt-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-sm md:text-base dt-heading">阶段目标与每日基线</h2>
          {todaySummary.countdownDays !== null && (
            <span
              className="px-2.5 py-0.5 text-xs font-bold"
              style={{
                backgroundColor:
                  todaySummary.countdownDays < 0 ? 'var(--danger-soft)' : 'var(--accent-soft)',
                color: todaySummary.countdownDays < 0 ? 'var(--danger)' : 'var(--text-primary)',
                border: '1.5px solid var(--border-color)',
                borderRadius: 'var(--radius-btn)',
              }}
            >
              {todaySummary.countdownDays > 0
                ? `距目标还有 ${todaySummary.countdownDays} 天`
                : todaySummary.countdownDays === 0
                ? '目标就是今天！'
                : `已超目标 ${Math.abs(todaySummary.countdownDays)} 天`}
            </span>
          )}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
          <label className="space-y-1">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>计划名称</span>
            <input
              type="text"
              value={plan.planName}
              onChange={(e) => patchPlan((prev) => ({ ...prev, planName: e.target.value }))}
              placeholder="如：春招冲刺 30 天"
              className="dt-input w-full px-3 py-2 text-xs"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>阶段目标（可选）</span>
            <input
              type="text"
              value={plan.goalTitle}
              onChange={(e) => patchPlan((prev) => ({ ...prev, goalTitle: e.target.value }))}
              placeholder="如：刷完 Java 与算法核心题"
              className="dt-input w-full px-3 py-2 text-xs"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>目标截止日期（可选）</span>
            <input
              type="date"
              value={plan.targetDate ?? ''}
              onChange={(e) => patchPlan((prev) => ({ ...prev, targetDate: e.target.value || null }))}
              className="dt-input w-full px-3 py-2 text-xs"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>默认每日目标题量 (1~500)</span>
            <input
              type="number"
              min={1}
              max={500}
              value={plan.dailyTargetCount}
              onChange={(e) =>
                patchPlan((prev) => ({
                  ...prev,
                  dailyTargetCount: Math.min(500, Math.max(1, Math.round(Number(e.target.value) || 20))),
                }))
              }
              className="dt-input w-full px-3 py-2 text-xs"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>每日目标时长（分钟）</span>
            <input
              type="number"
              min={5}
              max={600}
              value={plan.dailyMinutesTarget}
              onChange={(e) =>
                patchPlan((prev) => ({
                  ...prev,
                  dailyMinutesTarget: Math.min(600, Math.max(5, Math.round(Number(e.target.value) || 30))),
                }))
              }
              className="dt-input w-full px-3 py-2 text-xs"
            />
          </label>
        </div>
      </div>

      {/* Weekly schedule editor */}
      <div className="dt-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-sm md:text-base dt-heading">每周日程编排</h2>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => handleCopyDay('weekdays')}
              className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
            >
              <Copy className="w-3 h-3" />
              复制到工作日
            </button>
            <button
              type="button"
              onClick={() => handleCopyDay('all')}
              className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
            >
              <Copy className="w-3 h-3" />
              复制到每天
            </button>
          </div>
        </div>

        {/* Day selector tabs */}
        <div className="grid grid-cols-7 gap-1.5">
          {plan.weeklySchedule.map((d) => {
            const active = d.dayOfWeek === selectedDay
            const isToday = d.dayOfWeek === todayIso
            return (
              <button
                key={d.dayOfWeek}
                type="button"
                onClick={() => {
                  setSelectedDay(d.dayOfWeek)
                  setEditingTaskId(null)
                  setTaskDraft(emptyTaskDraft())
                }}
                className="p-2 text-center cursor-pointer transition space-y-0.5"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  border: active ? '2px solid var(--accent)' : '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                <div className="text-xs font-extrabold dt-heading flex items-center justify-center gap-0.5">
                  {DAY_LABELS[d.dayOfWeek]}
                  {isToday && (
                    <span
                      className="w-1.5 h-1.5 rounded-full inline-block shrink-0"
                      style={{ backgroundColor: 'var(--accent)' }}
                      title="今天"
                    />
                  )}
                </div>
                <div className="text-[10px]" style={{ color: d.isRestDay ? 'var(--warn)' : 'var(--text-secondary)' }}>
                  {d.isRestDay ? '休息' : `${d.tasks.length} 项`}
                </div>
              </button>
            )
          })}
        </div>

        {/* Current day settings */}
        <div className="dt-panel-alt p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-extrabold text-sm dt-heading">
              {DAY_LABELS[selectedDay]}
              {selectedDay === todayIso ? '（今日）' : ''}
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={currentDay.isRestDay}
                onChange={(e) =>
                  patchDay(selectedDay, (day) => ({ ...day, isRestDay: e.target.checked }))
                }
                className="accent-current w-3.5 h-3.5"
              />
              设为休息日
            </label>
          </div>
          {!currentDay.isRestDay && (
            <label className="inline-flex items-center gap-2">
              <span style={{ color: 'var(--text-secondary)' }}>当日目标题量覆盖（留空用默认 {plan.dailyTargetCount}）</span>
              <input
                type="number"
                min={1}
                max={500}
                value={currentDay.dailyTargetCount ?? ''}
                onChange={(e) => {
                  const raw = e.target.value.trim()
                  patchDay(selectedDay, (day) => ({
                    ...day,
                    dailyTargetCount: raw ? Math.min(500, Math.max(1, Math.round(Number(raw) || 1))) : null,
                  }))
                }}
                placeholder={String(plan.dailyTargetCount)}
                className="dt-input w-20 px-2 py-1 text-xs"
              />
            </label>
          )}
        </div>

        {/* Current day tasks */}
        <div className="space-y-2">
          {currentDay.isRestDay ? (
            <div className="p-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
              {DAY_LABELS[selectedDay]} 已设为休息日，好好调整状态；如需添加任务，取消上方勾选或直接新增任务即可。
            </div>
          ) : currentDay.tasks.length === 0 ? (
            <div className="p-6 text-center text-xs" style={{ color: 'var(--text-secondary)' }}>
              {DAY_LABELS[selectedDay]} 还没有安排任务，请在下方添加。
            </div>
          ) : (
            currentDay.tasks.map((task, idx) => (
              <div
                key={task.id}
                className="dt-panel-alt p-3 flex flex-wrap items-center justify-between gap-2.5 text-xs"
              >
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
                    <span className="font-bold text-sm">{task.title}</span>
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
                    <span className="inline-flex items-center gap-0.5">
                      <Clock className="w-3 h-3" />
                      {task.durationMinutes} 分钟
                    </span>
                    {task.note && <span>· {task.note}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMoveTask(idx, -1)}
                    className="dt-btn-secondary p-1.5 disabled:opacity-30"
                    title="上移"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === currentDay.tasks.length - 1}
                    onClick={() => handleMoveTask(idx, 1)}
                    className="dt-btn-secondary p-1.5 disabled:opacity-30"
                    title="下移"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEditTask(task)}
                    className="dt-btn-secondary p-1.5"
                    title="编辑任务"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteTask(task.id)}
                    className="dt-btn-secondary p-1.5"
                    style={{ color: 'var(--danger)' }}
                    title="删除任务"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Add / Edit task form */}
        <div
          className="p-4 space-y-3 border-t"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <div className="text-xs font-extrabold dt-heading flex items-center justify-between">
            <span>{editingTaskId ? `编辑「${DAY_LABELS[selectedDay]}」任务` : `新增「${DAY_LABELS[selectedDay]}」任务`}</span>
            {editingTaskId && (
              <button
                type="button"
                onClick={() => {
                  setEditingTaskId(null)
                  setTaskDraft(emptyTaskDraft())
                }}
                className="inline-flex items-center gap-0.5 cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="w-3.5 h-3.5" />
                取消编辑
              </button>
            )}
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
            <label className="space-y-1 sm:col-span-2">
              <span style={{ color: 'var(--text-secondary)' }}>任务名称 *</span>
              <input
                type="text"
                value={taskDraft.title}
                onChange={(e) => setTaskDraft((p) => ({ ...p, title: e.target.value }))}
                placeholder="如：Java 并发八股抽查"
                className="dt-input w-full px-3 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--text-secondary)' }}>开始时间（可选）</span>
              <input
                type="time"
                value={taskDraft.timeSlot}
                onChange={(e) => setTaskDraft((p) => ({ ...p, timeSlot: e.target.value }))}
                className="dt-input w-full px-3 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--text-secondary)' }}>预计时长（分钟）</span>
              <input
                type="number"
                min={5}
                max={240}
                value={taskDraft.durationMinutes}
                onChange={(e) => setTaskDraft((p) => ({ ...p, durationMinutes: e.target.value }))}
                className="dt-input w-full px-3 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--text-secondary)' }}>关联卡组</span>
              <select
                value={taskDraft.deckId}
                onChange={(e) => setTaskDraft((p) => ({ ...p, deckId: e.target.value }))}
                className="dt-input w-full px-2.5 py-1.5"
              >
                <option value="">全部卡组</option>
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--text-secondary)' }}>学习模式</span>
              <select
                value={taskDraft.mode}
                onChange={(e) => setTaskDraft((p) => ({ ...p, mode: e.target.value as StudyPlanMode }))}
                className="dt-input w-full px-2.5 py-1.5"
              >
                {PLAN_MODE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--text-secondary)' }}>目标题数</span>
              <input
                type="number"
                min={1}
                max={200}
                value={taskDraft.targetCount}
                onChange={(e) => setTaskDraft((p) => ({ ...p, targetCount: e.target.value }))}
                className="dt-input w-full px-3 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--text-secondary)' }}>备注（可选）</span>
              <input
                type="text"
                value={taskDraft.note}
                onChange={(e) => setTaskDraft((p) => ({ ...p, note: e.target.value }))}
                placeholder="如：先看错题"
                className="dt-input w-full px-3 py-1.5"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={handleSubmitTask}
            className="dt-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold"
          >
            {editingTaskId ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {editingTaskId ? '更新此任务' : '添加到当天日程'}
          </button>
        </div>
      </div>

      {/* Reminder Settings */}
      <div className="dt-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <h2 className="font-bold text-sm md:text-base dt-heading">日程提醒设置</h2>
          </div>
          <button
            type="button"
            onClick={triggerTestReminder}
            className="dt-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold"
          >
            <Bell className="w-3.5 h-3.5" />
            发送测试提醒
          </button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={reminderCfg.enabled}
              onChange={(e) =>
                patchPlan((prev) => ({
                  ...prev,
                  reminder: { ...(prev.reminder ?? DEFAULT_REMINDER_SETTINGS), enabled: e.target.checked },
                }))
              }
              className="accent-current w-4 h-4"
            />
            开启日程与未学提醒
          </label>

          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={reminderCfg.enableSound}
              onChange={(e) =>
                patchPlan((prev) => ({
                  ...prev,
                  reminder: { ...(prev.reminder ?? DEFAULT_REMINDER_SETTINGS), enableSound: e.target.checked },
                }))
              }
              className="accent-current w-4 h-4"
            />
            播放轻提示音
          </label>

          <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={reminderCfg.enableDesktopNotification}
              onChange={(e) =>
                patchPlan((prev) => ({
                  ...prev,
                  reminder: {
                    ...(prev.reminder ?? DEFAULT_REMINDER_SETTINGS),
                    enableDesktopNotification: e.target.checked,
                  },
                }))
              }
              className="accent-current w-4 h-4"
            />
            系统桌面通知
          </label>

          <div />

          <label className="space-y-1 sm:col-span-2">
            <span style={{ color: 'var(--text-secondary)' }}>每日未完成汇总提醒时间</span>
            <input
              type="time"
              value={reminderCfg.dailySummaryTime}
              onChange={(e) =>
                patchPlan((prev) => ({
                  ...prev,
                  reminder: {
                    ...(prev.reminder ?? DEFAULT_REMINDER_SETTINGS),
                    dailySummaryTime: e.target.value,
                  },
                }))
              }
              className="dt-input w-full px-3 py-1.5"
            />
          </label>

          <label className="space-y-1 sm:col-span-2">
            <span style={{ color: 'var(--text-secondary)' }}>任务提前提醒</span>
            <select
              value={reminderCfg.advanceMinutes}
              onChange={(e) =>
                patchPlan((prev) => ({
                  ...prev,
                  reminder: {
                    ...(prev.reminder ?? DEFAULT_REMINDER_SETTINGS),
                    advanceMinutes: Number(e.target.value) || 0,
                  },
                }))
              }
              className="dt-input w-full px-2.5 py-1.5"
            >
              <option value={0}>到点准时提醒</option>
              <option value={5}>提前 5 分钟</option>
              <option value={10}>提前 10 分钟</option>
              <option value={15}>提前 15 分钟</option>
              <option value={30}>提前 30 分钟</option>
            </select>
          </label>
        </div>
        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
          注：修改提醒设置后请点击右上角「保存计划」生效。软件运行期间会按上述时间自动检查今日未学任务并弹出提醒卡片。
        </p>
      </div>

      {/* Specific Date Planning (Today / Tomorrow / Day After / Custom) */}
      <div className="dt-panel p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-sm md:text-base dt-heading">近期指定日期规划（含明日计划）</h2>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {[
              { label: '今天', key: todayKey },
              { label: '明天', key: tomorrowKey },
              { label: '后天', key: dayAfterKey },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setSpecificDate(item.key)}
                className="px-2.5 py-1 font-bold cursor-pointer"
                style={{
                  backgroundColor: specificDate === item.key ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  border: specificDate === item.key ? '1.5px solid var(--accent)' : '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                {item.label}
              </button>
            ))}
            <input
              type="date"
              value={specificDate}
              onChange={(e) => e.target.value && setSpecificDate(e.target.value)}
              className="dt-input px-2 py-1 text-xs"
            />
          </div>
        </div>

        <div className="space-y-2">
          {specificDateSummary.tasks.length === 0 ? (
            <div className="dt-panel-alt p-3.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              {specificDate}（{specificDateSummary.dayLabel}）暂无任何任务，在下方可直接添加该日专属任务。
            </div>
          ) : (
            specificDateSummary.tasks.map((task) => (
              <div
                key={`${task.source}-${task.id}`}
                className="dt-panel-alt p-3 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {task.timeSlot && <span className="font-mono font-bold">{task.timeSlot}</span>}
                    <span className="font-bold text-sm">{task.title}</span>
                    <span
                      className="px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-secondary)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 'var(--radius-btn)',
                      }}
                    >
                      {task.source === 'date' ? '专属规划' : '每周固定'}
                    </span>
                  </div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {task.deckId ? (deckNameMap.get(task.deckId) ?? '已删除卡组') : '全部卡组'} · {getModeLabel(task.mode)} · {task.targetCount} 题
                  </div>
                </div>
                {task.source === 'date' && (
                  <button
                    type="button"
                    disabled={dateTaskBusy}
                    onClick={() => void handleRemoveSpecificDateTask(task.id)}
                    className="dt-btn-secondary p-1.5"
                    style={{ color: 'var(--danger)' }}
                    title="删除该日专属任务"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2 text-xs">
          <input
            value={dateTaskTitle}
            onChange={(e) => setDateTaskTitle(e.target.value)}
            placeholder={`为 ${specificDate} 添加专属任务`}
            className="dt-input sm:col-span-2 px-3 py-1.5"
          />
          <input
            type="time"
            value={dateTaskTime}
            onChange={(e) => setDateTaskTime(e.target.value)}
            className="dt-input px-2 py-1.5"
          />
          <select
            value={dateTaskDeckId}
            onChange={(e) => setDateTaskDeckId(e.target.value)}
            className="dt-input px-2 py-1.5"
          >
            <option value="">全部卡组</option>
            {decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <div className="flex gap-1.5">
            <select
              value={dateTaskMode}
              onChange={(e) => setDateTaskMode(e.target.value as StudyPlanMode)}
              className="dt-input flex-1 min-w-0 px-1.5 py-1.5"
            >
              {PLAN_MODE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={200}
              value={dateTaskCount}
              onChange={(e) => setDateTaskCount(e.target.value)}
              className="dt-input w-14 px-1.5 py-1.5"
              title="目标题数"
            />
          </div>
        </div>
        <button
          type="button"
          disabled={dateTaskBusy}
          onClick={() => void handleAddSpecificDateTask()}
          className="dt-btn-primary inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-bold"
        >
          <Plus className="w-3.5 h-3.5" />
          添加到 {specificDate}
        </button>
      </div>

      {/* Weekly overview grid */}
      <div className="dt-panel p-5 space-y-3">
        <h2 className="font-bold text-sm md:text-base dt-heading">每周 7 天总览</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {plan.weeklySchedule.map((day) => {
            const isToday = day.dayOfWeek === todayIso
            const active = day.dayOfWeek === selectedDay
            return (
              <button
                key={day.dayOfWeek}
                type="button"
                onClick={() => setSelectedDay(day.dayOfWeek)}
                className="text-left p-2.5 cursor-pointer transition flex flex-col gap-1.5 min-h-[108px]"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface-alt)',
                  border: isToday ? '2px solid var(--accent)' : '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                <div className="flex items-center justify-between text-xs font-extrabold dt-heading">
                  <span>{DAY_LABELS[day.dayOfWeek]}</span>
                  {isToday && (
                    <span className="text-[10px]" style={{ color: 'var(--accent)' }}>
                      今日
                    </span>
                  )}
                </div>
                {day.isRestDay ? (
                  <div className="text-[11px] font-semibold mt-1" style={{ color: 'var(--warn)' }}>
                    休息日
                  </div>
                ) : day.tasks.length === 0 ? (
                  <div className="text-[11px] mt-1" style={{ color: 'var(--text-secondary)' }}>
                    暂无任务
                  </div>
                ) : (
                  <div className="space-y-1">
                    {day.tasks.slice(0, 3).map((t) => (
                      <div key={t.id} className="text-[11px] leading-snug truncate">
                        {t.timeSlot ? `${t.timeSlot} ` : ''}
                        {t.title}
                      </div>
                    ))}
                    {day.tasks.length > 3 && (
                      <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                        +{day.tasks.length - 3} 项
                      </div>
                    )}
                  </div>
                )}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
