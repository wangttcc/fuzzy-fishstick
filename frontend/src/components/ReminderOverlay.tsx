import { useNavigate } from 'react-router-dom'
import { Bell, CalendarDays, Check, Clock, Play, Settings, X } from 'lucide-react'
import { api } from '../api/client'
import { useReminder } from '../context/ReminderContext'
import { getModeLabel, type DayPlanTaskItem } from '../utils/studyPlan'
import { saveStudyReturnTarget, setActiveStudySessionId } from '../utils/studyNav'

export function ReminderOverlay() {
  const navigate = useNavigate()
  const {
    plan,
    todaySummary,
    tomorrowSummary,
    activeToast,
    drawerOpen,
    closeDrawer,
    dismissToast,
    snoozeToast,
    triggerTestReminder,
    toggleTask,
  } = useReminder()

  async function runTask(task: DayPlanTaskItem) {
    dismissToast()
    closeDrawer()
    if (task.mode === 'Review') {
      const target = task.deckId ? `/review?deckId=${encodeURIComponent(task.deckId)}` : '/review'
      navigate(target, { state: { returnTo: '/', returnLabel: '返回学习计划' } })
      return
    }
    try {
      const res = await api.createSession({
        mode: task.mode === 'Mistakes' ? 'Cram' : task.mode,
        deckId: task.deckId ?? undefined,
        limit: task.targetCount,
        mistakesOnly: task.mode === 'Mistakes',
      })
      const returnState = { returnTo: '/', returnLabel: '返回学习计划' }
      saveStudyReturnTarget(res.id, returnState)
      setActiveStudySessionId(res.id)
      navigate(`/study/${res.id}`, { state: returnState })
    } catch {
      navigate('/')
    }
  }

  const unfinishedToday = todaySummary?.tasks.filter((t) => !t.completed) ?? []
  const tomorrowTasks = tomorrowSummary?.tasks ?? []

  return (
    <>
      {/* Global floating reminder toast */}
      {activeToast && (
        <div
          className="fixed top-4 right-4 z-[60] w-[min(360px,calc(100vw-2rem))] dt-panel p-4 space-y-3"
          style={{
            borderColor: 'var(--accent)',
            boxShadow: '4px 4px 0 var(--border-color)',
          }}
          role="alert"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 font-extrabold text-sm dt-heading">
              <Bell className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
              {activeToast.title}
            </div>
            <button
              type="button"
              onClick={dismissToast}
              className="p-0.5 cursor-pointer opacity-70 hover:opacity-100"
              aria-label="关闭提醒"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {activeToast.message}
          </p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => snoozeToast(10)}
              className="dt-btn-secondary px-2.5 py-1.5 text-[11px] font-bold"
            >
              10分钟后再提醒
            </button>
            <button
              type="button"
              onClick={dismissToast}
              className="dt-btn-secondary px-2.5 py-1.5 text-[11px]"
            >
              知道了
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeToast.task) {
                  void runTask(activeToast.task)
                } else {
                  dismissToast()
                  navigate('/')
                }
              }}
              className="dt-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-bold"
            >
              <Play className="w-3 h-3" />
              立即去学
            </button>
          </div>
        </div>
      )}

      {/* Reminder Center Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40"
          onClick={closeDrawer}
          role="dialog"
          aria-modal="true"
          aria-label="日程提醒中心"
        >
          <div
            className="w-full max-w-md h-full overflow-y-auto p-4 md:p-5 space-y-4 flex flex-col"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderLeft: 'var(--border-width) solid var(--border-color)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--border-color)' }}>
              <div className="flex items-center gap-2 font-extrabold text-base dt-heading">
                <Bell className="w-4 h-4" style={{ color: 'var(--accent)' }} />
                日程提醒中心
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                className="dt-btn-secondary p-1.5"
                aria-label="关闭提醒中心"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Today Unfinished */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-extrabold dt-heading">
                <span>
                  今日未学清单（{unfinishedToday.length} 项）
                </span>
                {todaySummary && todaySummary.overdueCount > 0 && (
                  <span style={{ color: 'var(--danger)' }}>
                    {todaySummary.overdueCount} 项已过点
                  </span>
                )}
              </div>

              {!plan?.enabled ? (
                <div className="dt-panel-alt p-3.5 text-xs space-y-2" style={{ color: 'var(--text-secondary)' }}>
                  <p>你还未启用学习计划或添加今日/明日任务。</p>
                  <button
                    type="button"
                    onClick={() => {
                      closeDrawer()
                      navigate('/plan')
                    }}
                    className="dt-btn-primary px-3 py-1.5 text-xs font-bold"
                  >
                    去设置日程计划
                  </button>
                </div>
              ) : unfinishedToday.length === 0 ? (
                <div className="dt-panel-alt p-3.5 text-xs font-semibold" style={{ color: 'var(--success)' }}>
                  🎉 今日日程任务已全部完成！可以顺手规划一下明天的学习内容。
                </div>
              ) : (
                <div className="space-y-2">
                  {unfinishedToday.map((task) => (
                    <div
                      key={`${task.source}-${task.id}`}
                      className="dt-panel-alt p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => todaySummary && void toggleTask(todaySummary.date, task.id, true)}
                          className="mt-0.5 w-4 h-4 rounded shrink-0 flex items-center justify-center cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg-surface)',
                            border: '1.5px solid var(--border-color)',
                          }}
                          title="标记为已完成"
                          aria-label={`标记 ${task.title} 为已完成`}
                        >
                          <Check className="w-3 h-3 opacity-0 hover:opacity-50" />
                        </button>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold truncate">{task.title}</span>
                            {task.isOverdue && (
                              <span
                                className="px-1.5 py-0.5 text-[10px] font-bold"
                                style={{
                                  backgroundColor: 'var(--danger-soft)',
                                  color: 'var(--danger)',
                                  borderRadius: 'var(--radius-btn)',
                                }}
                              >
                                已过点
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                            {task.timeSlot && (
                              <span className="inline-flex items-center gap-0.5 font-mono">
                                <Clock className="w-3 h-3" />
                                {task.timeSlot}
                              </span>
                            )}
                            <span>{getModeLabel(task.mode)} · {task.targetCount} 题</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void runTask(task)}
                        className="dt-btn-primary px-2.5 py-1 text-[11px] shrink-0"
                      >
                        去学
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Tomorrow Preview */}
            <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--border-color)' }}>
              <div className="flex items-center justify-between text-xs font-extrabold dt-heading">
                <span className="inline-flex items-center gap-1.5">
                  <CalendarDays className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                  明日学习预告（{tomorrowSummary ? `${tomorrowSummary.date.slice(5)} ${tomorrowSummary.dayLabel}` : '明天'}）
                </span>
                <button
                  type="button"
                  onClick={() => {
                    closeDrawer()
                    navigate('/?tab=tomorrow')
                  }}
                  className="font-semibold cursor-pointer"
                  style={{ color: 'var(--accent)' }}
                >
                  去规划 →
                </button>
              </div>
              {tomorrowTasks.length === 0 ? (
                <div className="dt-panel-alt p-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  明天暂时还没有安排任务，点击右上角「去规划」提前排好。
                </div>
              ) : (
                <div className="space-y-1.5">
                  {tomorrowTasks.slice(0, 6).map((t) => (
                    <div key={`${t.source}-${t.id}`} className="dt-panel-alt px-3 py-2 text-xs flex items-center justify-between gap-2">
                      <span className="font-semibold truncate">
                        {t.timeSlot ? `${t.timeSlot} ` : ''}
                        {t.title}
                      </span>
                      <span className="text-[11px] shrink-0" style={{ color: 'var(--text-secondary)' }}>
                        {getModeLabel(t.mode)} · {t.targetCount}题
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer actions */}
            <div className="mt-auto pt-3 border-t space-y-2.5" style={{ borderColor: 'var(--border-color)' }}>
              <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                提醒状态：
                <b style={{ color: plan?.reminder?.enabled !== false ? 'var(--success)' : 'var(--warn)' }}>
                  {plan?.reminder?.enabled !== false ? '已开启' : '已关闭'}
                </b>
                {plan?.reminder?.dailySummaryTime && ` · 每日汇总 ${plan.reminder.dailySummaryTime}`}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={triggerTestReminder}
                  className="dt-btn-secondary flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold"
                >
                  <Bell className="w-3.5 h-3.5" />
                  测试提醒
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeDrawer()
                    navigate('/plan')
                  }}
                  className="dt-btn-primary flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold"
                >
                  <Settings className="w-3.5 h-3.5" />
                  提醒设置
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
