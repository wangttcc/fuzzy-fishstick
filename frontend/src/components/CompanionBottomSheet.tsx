import { useEffect, useState } from 'react'
import { Play, Pause, RotateCcw, Moon, Sparkles, X, Maximize2, Minimize2 } from 'lucide-react'
import { useCompanion } from '../context/CompanionContext'
import { useTheme, THEMES } from '../context/ThemeContext'
import { WhaleProgressBar } from './WhaleProgressBar'
import { WhaleGirlPortrait } from './WhaleGirlPortrait'
import { MOOD_LABELS, getCompanionDisplayName, getCompanionImage } from './companionAssets'

export function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export function CompanionBottomSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { companion, theme, setTheme } = useTheme()
  const [imgFailed, setImgFailed] = useState<Record<string, boolean>>({})
  const {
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
    toggleFullscreen,
    triggerSleep,
    wakeUp,
  } = useCompanion()

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null
  const currentLabel = MOOD_LABELS[mood]
  const currentImg = getCompanionImage(companion, mood)
  const companionName = getCompanionDisplayName(companion)

  return (
    <div
      className="md:hidden fixed inset-0 z-50 flex flex-col justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`${companionName}伴学空间`}
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/45 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-up Sheet */}
      <div className="dt-bottom-sheet relative z-10 max-h-[88dvh] overflow-y-auto px-4 pt-3 pb-5 pb-safe space-y-3.5">
        {showSpeedlines && <div className="dt-speedlines absolute inset-0 z-20 rounded-t-[20px]" />}

        {/* Handle */}
        <div className="w-10 h-1 rounded-full mx-auto opacity-30" style={{ backgroundColor: 'var(--text-primary)' }} />

        {/* Header */}
        <div className="flex items-center justify-between gap-2 relative z-10">
          <div className="flex items-center gap-1.5 font-extrabold text-sm dt-heading">
            <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            {companionName}伴学空间
            {streak >= 2 && (
              <span
                className="text-[11px] px-1.5 py-0.5 font-bold"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  border: '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                连胜 {streak}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {companion !== 'none' && (
              <button
                type="button"
                onClick={mood === 'sleeping' ? wakeUp : triggerSleep}
                className="dt-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-xs"
              >
                <Moon className="w-3 h-3" />
                {mood === 'sleeping' ? '唤醒' : '小憩'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="dt-btn-secondary inline-flex items-center gap-1 px-2 py-1 text-xs"
            >
              <X className="w-3.5 h-3.5" />
              收起
            </button>
          </div>
        </div>

        {/* Portrait + Speech Bubble + Pomodoro */}
        <div className="flex gap-3 items-stretch relative z-10">
          {companion !== 'none' && (
            <div
              onClick={() => {
                if (mood === 'sleeping') wakeUp()
              }}
              className="relative w-32 shrink-0 min-h-[176px] overflow-hidden flex items-end justify-center cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-app)',
                border: '2.5px solid var(--border-color)',
                borderRadius: 'var(--radius-btn)',
              }}
            >
              {!imgFailed[currentImg] ? (
                <img
                  src={currentImg}
                  alt={`${companionName} - ${currentLabel}`}
                  className="w-full h-full object-cover object-top"
                  draggable={false}
                  onError={() => setImgFailed((prev) => ({ ...prev, [currentImg]: true }))}
                />
              ) : (
                <WhaleGirlPortrait mood={mood} />
              )}
              <span
                className="absolute bottom-1.5 inset-x-1.5 text-center text-[10px] font-bold py-0.5 truncate"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  border: '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                {mood === 'sleeping' ? '轻点唤醒' : currentLabel}
              </span>
            </div>
          )}

          <div className="flex-1 min-w-0 flex flex-col gap-2.5">
            <div
              className="p-2.5 text-xs leading-relaxed font-medium"
              style={{
                backgroundColor: 'var(--bg-surface-alt)',
                color: 'var(--text-primary)',
                border: '2px solid var(--border-color)',
                borderRadius: '10px',
              }}
            >
              {bubbleText}
            </div>

            <div className="dt-panel-alt p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold">
                <span>🍅 番茄专注钟</span>
                <span style={{ color: 'var(--text-secondary)' }}>
                  {isRunning ? '专注中' : `已完成 ${completedPomodoros}`}
                </span>
              </div>
              <div className="text-2xl font-extrabold text-center font-mono tabular-nums tracking-wider">
                {formatClock(secondsLeft)}
              </div>
              <div className="grid grid-cols-3 gap-1 text-[11px]">
                {[15, 25, 45].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPomodoroMinutes(m)}
                    className="py-1 font-semibold cursor-pointer"
                    style={{
                      backgroundColor: durationMinutes === m ? 'var(--accent-soft)' : 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      border: '1.5px solid var(--border-color)',
                      borderRadius: 'var(--radius-btn)',
                    }}
                  >
                    {m}分
                  </button>
                ))}
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    if (isRunning) {
                      pausePomodoro()
                    } else {
                      onClose()
                      startPomodoro()
                    }
                  }}
                  className="dt-btn-primary flex-1 py-1.5 text-xs inline-flex items-center justify-center gap-1"
                >
                  {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isRunning ? '暂停' : '开始'}
                </button>
                <button
                  type="button"
                  onClick={resetPomodoro}
                  className="dt-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center justify-center"
                  aria-label="重置计时"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose()
                    toggleFullscreen()
                  }}
                  className="dt-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center justify-center"
                  aria-label={isFullscreen ? '退出全屏' : '全屏专注'}
                  title={isFullscreen ? '退出全屏' : '全屏专注'}
                >
                  {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Today Progress */}
        <div className="relative z-10">
          <WhaleProgressBar label="今日目标" value={todayCompleted} max={dailyGoal} />
        </div>

        {/* Quick 5-Theme Switcher */}
        <div
          className="flex items-center justify-between gap-2 pt-2 border-t relative z-10"
          style={{ borderColor: 'var(--border-color)' }}
        >
          <span className="text-[11px] font-semibold" style={{ color: 'var(--text-secondary)' }}>
            快速换肤
          </span>
          <div className="flex items-center gap-2.5">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                title={t.name}
                aria-label={t.name}
                className={`w-6 h-6 rounded-full cursor-pointer transition ${
                  theme === t.id ? 'scale-115 ring-2 ring-offset-1' : 'opacity-80'
                }`}
                style={{
                  backgroundColor: t.swatchBg,
                  border: `2px solid ${t.swatchBorder}`,
                  boxShadow: `inset -5px -5px 0 ${t.swatchAccent}`,
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
