import type { HeatmapPoint } from '../types'

function cellStyle(count: number): { backgroundColor: string; opacity: number } {
  if (count <= 0) return { backgroundColor: 'var(--bg-surface-alt)', opacity: 1 }
  if (count <= 3) return { backgroundColor: 'var(--accent)', opacity: 0.35 }
  if (count <= 8) return { backgroundColor: 'var(--accent)', opacity: 0.65 }
  return { backgroundColor: 'var(--accent)', opacity: 1 }
}

export function Heatmap({ data }: { data: HeatmapPoint[] }) {
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-15 sm:grid-cols-18 md:grid-cols-30 gap-1.5">
        {data.map((pt) => (
          <div
            key={pt.date}
            title={`${pt.date}：复习 ${pt.count} 次`}
            className="aspect-square transition hover:scale-110"
            style={{
              ...cellStyle(pt.count),
              border: '1px solid var(--border-color)',
              borderRadius: '2px',
            }}
          />
        ))}
      </div>
      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
        <span>近 90 天复习活跃度</span>
        <div className="flex items-center gap-1">
          <span>少</span>
          {[0, 2, 5, 10].map((c) => (
            <span
              key={c}
              className="w-2.5 h-2.5 inline-block"
              style={{
                ...cellStyle(c),
                border: '1px solid var(--border-color)',
                borderRadius: '2px',
              }}
            />
          ))}
          <span>多</span>
        </div>
      </div>
    </div>
  )
}
