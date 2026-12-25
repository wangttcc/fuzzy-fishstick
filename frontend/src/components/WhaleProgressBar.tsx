export function WhaleIcon({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 44" className={className} fill="none" aria-hidden="true">
      {/* Water spout */}
      <path
        d="M24 11 C22 5, 17 5, 16 9 M26 10 C27 4, 32 4, 33 8"
        stroke="var(--accent)"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      {/* Whale body */}
      <path
        d="M6 25 C6 15, 16 11, 29 11 C40 11, 47 18, 50 24 C53 21, 57 18, 60 19 C59 24, 57 27, 54 29 C57 31, 59 34, 58 37 C54 36, 51 34, 49 31 C45 36, 37 39, 26 39 C13 39, 6 33, 6 25 Z"
        fill="var(--accent)"
        stroke="var(--border-color)"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      {/* Belly */}
      <path
        d="M11 31 C16 36, 31 37, 41 33"
        stroke="var(--bg-surface)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* Eye */}
      <circle cx="18" cy="24" r="2.5" fill="var(--bg-surface)" />
      <circle cx="18.6" cy="24" r="1.2" fill="var(--border-color)" />
      {/* Little fin */}
      <path
        d="M31 28 C33 32, 37 33, 39 30"
        stroke="var(--border-color)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function WhaleProgressBar({
  label,
  value,
  max,
  showFraction = true,
}: {
  label: string
  value: number
  max: number
  showFraction?: boolean
}) {
  const safeMax = Math.max(1, max)
  const pct = Math.min(100, Math.max(0, Math.round((value / safeMax) * 100)))

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs font-semibold">
        <span style={{ color: 'var(--text-primary)' }}>
          {label}：{pct}%
        </span>
        {showFraction && (
          <span style={{ color: 'var(--text-secondary)' }}>
            {value} / {safeMax}
          </span>
        )}
      </div>
      <div
        className="relative h-4 w-full overflow-visible"
        style={{
          backgroundColor: 'var(--bg-surface-alt)',
          border: 'var(--border-width) solid var(--border-color)',
          borderRadius: 'var(--radius-btn)',
        }}
      >
        <div
          className="h-full transition-all duration-300"
          style={{
            width: `${pct}%`,
            backgroundColor: 'var(--accent)',
            borderRadius: 'calc(var(--radius-btn) - 2px)',
          }}
        />
        <div
          className="absolute -top-3.5 transition-all duration-300 -translate-x-1/2 pointer-events-none"
          style={{ left: `${Math.min(96, Math.max(4, pct))}%` }}
        >
          <WhaleIcon className="w-8 h-6 drop-shadow-[1px_1px_0_rgba(0,0,0,0.45)]" />
        </div>
      </div>
    </div>
  )
}
