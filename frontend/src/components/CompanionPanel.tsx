import { useState } from 'react'
import { Play, Pause, RotateCcw, Moon, Sparkles, PanelRightClose, Maximize2, Minimize2 } from 'lucide-react'
import { useCompanion, type CompanionMood } from '../context/CompanionContext'
import { useTheme } from '../context/ThemeContext'
import { WhaleProgressBar } from './WhaleProgressBar'
import { WhaleGirlPortrait } from './WhaleGirlPortrait'
import { MOOD_LABELS, getCompanionDisplayName, getCompanionImage } from './companionAssets'

function formatTime(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60)
  const s = totalSeconds % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function InkWhaleMascot({ mood }: { mood: CompanionMood }) {
  return (
    <div className="flex flex-col items-center justify-center py-6 select-none">
      <svg viewBox="0 0 180 130" className="w-40 h-28" fill="none">
        {mood === 'cheering' && (
          <g stroke="var(--accent)" strokeWidth="3" strokeLinecap="round">
            <path d="M55 20 L48 8" />
            <path d="M72 14 L70 2" />
            <path d="M90 14 L92 2" />
            <path d="M108 20 L116 8" />
          </g>
        )}
        {mood === 'focusing' && (
          <g stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round">
            <path d="M62 24 C56 12, 46 12, 44 22" />
            <path d="M66 22 C66 10, 76 10, 78 20" />
          </g>
        )}
        <path
          d="M20 72 C20 42, 48 28, 86 28 C118 28, 138 46, 146 64 C156 54, 166 48, 173 52 C170 64, 165 73, 157 78 C164 84, 170 92, 166 101 C156 98, 148 92, 142 84 C132 98, 109 106, 78 106 C38 106, 20 92, 20 72 Z"
          fill="var(--accent-soft)"
          stroke="var(--border-color)"
          strokeWidth="4"
          strokeLinejoin="round"
        />
        <path
          d="M34 86 C52 100, 96 102, 124 88"
          stroke="var(--accent)"
          strokeWidth="5"
          strokeLinecap="round"
        />
        {/* Eyes based on mood */}
        {mood === 'sleeping' ? (
          <path d="M50 68 Q56 73 62 68" stroke="var(--border-color)" strokeWidth="3.5" strokeLinecap="round" />
        ) : mood === 'cheering' ? (
          <path d="M50 66 Q56 58 62 66" stroke="var(--border-color)" strokeWidth="3.5" strokeLinecap="round" />
        ) : (
          <circle cx="56" cy="65" r="4.5" fill="var(--border-color)" />
        )}
        {mood === 'thinking' && (
          <circle cx="56" cy="65" r="10" stroke="var(--border-color)" strokeWidth="2.5" />
        )}
        {/* Mouth */}
        {mood === 'cheering' ? (
          <path d="M40 79 Q49 88 58 79" stroke="var(--border-color)" strokeWidth="3" strokeLinecap="round" />
        ) : mood === 'sleeping' ? (
          <circle cx="44" cy="79" r="3" fill="var(--accent)" />
        ) : (
          <path d="M42 79 Q49 83 56 79" stroke="var(--border-color)" strokeWidth="2.8" strokeLinecap="round" />
        )}
        {/* Little blush */}
        <ellipse cx="71" cy="74" rx="6" ry="3.5" fill="var(--accent)" opacity="0.35" />
      </svg>
    </div>
  )
}

export function CompanionPanel() {
  const { companion, setPanelOpen } = useTheme()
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

  const currentLabel = MOOD_LABELS[mood]
  const currentImg = getCompanionImage(companion, mood)
  const companionName = getCompanionDisplayName(companion)

  return (
    <aside
      className="w-[304px] shrink-0 h-full overflow-y-auto p-3.5 space-y-3.5 flex flex-col"
      style={{
        backgroundColor: 'var(--bg-sidebar)',
        borderLeft: 'var(--border-width) solid var(--border-color)',
      }}
    >
      {/* Panel header */}
      <div className="flex items-center justify-between px-0.5">
        <div className="flex items-center gap-1.5 text-xs font-bold dt-heading" style={{ color: 'var(--text-on-app)' }}>
          <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
          伴学空间
        </div>
        <button
          type="button"
          onClick={() => setPanelOpen(false)}
          className="p-1 rounded hover:opacity-80 cursor-pointer"
          style={{ color: 'var(--text-muted-on-app)' }}
          title="折叠伴学栏"
        >
          <PanelRightClose className="w-4 h-4" />
        </button>
      </div>

      {/* Pomodoro Timer Panel */}
      <div className="dt-panel p-4 space-y-3 dt-screentone">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold dt-heading">🍅 番茄专注钟</span>
          <span
            className="text-[11px] px-2 py-0.5 font-semibold"
            style={{
              backgroundColor: isRunning ? 'var(--accent)' : 'var(--bg-surface-alt)',
              color: isRunning ? 'var(--accent-text)' : 'var(--text-secondary)',
              borderRadius: 'var(--radius-btn)',
              border: '1.5px solid var(--border-color)',
            }}
          >
            {isRunning ? '专注中' : `已完成 ${completedPomodoros}`}
          </span>
        </div>

        <div
          className="text-4xl font-extrabold text-center tracking-wider tabular-nums dt-heading py-1"
          style={{ color: 'var(--text-primary)' }}
        >
          {formatTime(secondsLeft)}
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-xs">
          {[15, 25, 45].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setPomodoroMinutes(m)}
              className="py-1 font-semibold cursor-pointer transition"
              style={{
                backgroundColor: durationMinutes === m ? 'var(--accent-soft)' : 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1.5px solid var(--border-color)',
                borderRadius: 'var(--radius-btn)',
              }}
            >
              {m} 分钟
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={isRunning ? pausePomodoro : startPomodoro}
            className="dt-btn-primary flex-1 py-1.5 text-xs inline-flex items-center justify-center gap-1"
          >
            {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {isRunning ? '暂停' : '开始专注'}
          </button>
          <button
            type="button"
            onClick={resetPomodoro}
            className="dt-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center justify-center"
            title="重置计时"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="dt-btn-secondary px-2.5 py-1.5 text-xs inline-flex items-center justify-center"
            title={isFullscreen ? '退出全屏 (Esc)' : '全屏专注 (F11)'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>

        <div className="pt-2">
          <WhaleProgressBar label="今日目标" value={todayCompleted} max={dailyGoal} />
        </div>
      </div>

      {/* Companion Portrait & Comic Speech Bubble */}
      {companion !== 'none' && (
        <div className="dt-panel flex-1 min-h-[340px] flex flex-col p-3.5 relative overflow-hidden">
          {/* Speed-lines overlay on cheering */}
          {showSpeedlines && <div className="dt-speedlines absolute inset-0 z-20" />}

          {/* Top status row */}
          <div className="flex items-center justify-between gap-2 z-10">
            <span
              className="text-[11px] font-bold px-2 py-0.5"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--text-primary)',
                border: '1.5px solid var(--border-color)',
                borderRadius: 'var(--radius-btn)',
              }}
            >
              {currentLabel}
              {streak >= 2 ? ` · 连胜 ${streak}` : ''}
            </span>
            <button
              type="button"
              onClick={mood === 'sleeping' ? wakeUp : triggerSleep}
              className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface-alt)',
                color: 'var(--text-secondary)',
                border: '1.5px solid var(--border-color)',
                borderRadius: 'var(--radius-btn)',
              }}
              title={mood === 'sleeping' ? `叫醒${companionName}` : `让${companionName}小憩`}
            >
              <Moon className="w-3 h-3" />
              {mood === 'sleeping' ? '唤醒' : '小憩'}
            </button>
          </div>

          {/* Speech bubble */}
          <div className="dt-speech-bubble px-3 py-2 mt-3 text-xs leading-relaxed font-medium z-10">
            {bubbleText}
          </div>

          {/* Character stage */}
          <div
            onClick={() => {
              if (mood === 'sleeping') wakeUp()
            }}
            className={`relative flex-1 mt-3 flex items-end justify-center overflow-hidden ${
              mood === 'sleeping' ? 'cursor-pointer' : ''
            }`}
            style={{
              backgroundColor: 'var(--bg-app)',
              border: '2px solid var(--border-color)',
              borderRadius: 'var(--radius-btn)',
            }}
            title={mood === 'sleeping' ? `点击唤醒${companionName}` : undefined}
          >
            {imgFailed[currentImg] ? (
              companion === 'whale-girl' ? (
                <WhaleGirlPortrait mood={mood} />
              ) : (
                <InkWhaleMascot mood={mood} />
              )
            ) : (
              <img
                src={currentImg}
                alt={`${companionName} - ${currentLabel}`}
                className="w-full h-full object-cover object-top transition-transform duration-300"
                draggable={false}
                onError={() => setImgFailed((prev) => ({ ...prev, [currentImg]: true }))}
              />
            )}

            {/* Floating Zzz onomatopoeia when sleeping (skip when real painted sleeping.jpg already shows Zzz) */}
            {mood === 'sleeping' && imgFailed[currentImg] && (
              <div className="absolute top-6 right-8 flex gap-1 pointer-events-none">
                <span className="dt-zzz text-xl">Z</span>
                <span className="dt-zzz dt-zzz-2 text-2xl">z</span>
                <span className="dt-zzz dt-zzz-3 text-lg">z</span>
              </div>
            )}

            {mood === 'sleeping' && (
              <div
                className="absolute bottom-2 inset-x-2 text-center text-[11px] font-bold py-1"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                轻点唤醒继续学习
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  )
}
