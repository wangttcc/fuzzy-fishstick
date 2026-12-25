import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Flame, Clock, Sparkles, CheckCircle2, Play, MessageSquare, BookOpen, AlertTriangle, Upload } from 'lucide-react'
import { api } from '../api/client'
import type { DeckSummary, StatsOverview } from '../types'
import { Heatmap } from '../components/Heatmap'
import { WhaleProgressBar } from '../components/WhaleProgressBar'
import { useCompanion } from '../context/CompanionContext'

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
  const [overview, setOverview] = useState<StatsOverview | null>(null)
  const [decks, setDecks] = useState<DeckSummary[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    Promise.all([api.getOverview(), api.getDecks(), api.getSettings()])
      .then(([ov, dk, st]) => {
        setOverview(ov)
        setDecks(dk)
        setTodayCompleted(ov.completedToday)
        if (st?.preferences?.dailyNewLimit) setDailyGoal(st.preferences.dailyNewLimit)
      })
      .catch((e) => setError(e.message))
  }, [setTodayCompleted, setDailyGoal])

  async function startSession(mode: string, deckId?: string, updateFsrs = true) {
    try {
      setBusy(true)
      setError('')
      const res = await api.createSession({ mode, deckId, updateFsrs })
      navigate(`/study/${res.id}`)
    } catch (e: any) {
      setError(e.message ?? '创建会话失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Header panel */}
      <div className="dt-panel p-4 md:p-5 dt-screentone space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 md:gap-4">
          <h1 className="text-xl md:text-2xl font-extrabold dt-heading">今日学习计划</h1>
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
          label="今日专注进度"
          value={overview?.completedToday ?? 0}
          max={Math.max(dailyGoal, overview?.dueToday ?? 0, 1)}
        />
      </div>

      {error && (
        <div className="dt-panel p-3 text-sm" style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}>
          {error}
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
                className="flex items-center justify-between pt-3 border-t"
                style={{ borderColor: 'var(--border-color)' }}
              >
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  <b style={{ color: 'var(--text-primary)' }}>{d.totalCount}</b> 条
                  {d.dueCount > 0 ? (
                    <span style={{ color: 'var(--warn)' }}> · {d.dueCount} 待复习</span>
                  ) : d.newCount > 0 ? (
                    <span style={{ color: 'var(--accent)' }}> · {d.newCount} 新卡</span>
                  ) : null}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={d.totalCount === 0}
                    onClick={() => navigate(`/review?deckId=${encodeURIComponent(d.id)}`)}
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
