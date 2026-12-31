import { useState } from 'react'
import type { HeatmapPoint } from '../types'

const LEVELS = [
  'var(--bg-surface-alt)',
  'var(--accent-soft)',
  'color-mix(in srgb, var(--accent) 45%, var(--bg-surface))',
  'color-mix(in srgb, var(--accent) 75%, var(--bg-surface))',
  'var(--accent)',
]

function levelOf(count: number): number {
  if (count <= 0) return 0
  if (count <= 3) return 1
  if (count <= 8) return 2
  if (count <= 15) return 3
  return 4
}

export function Heatmap({ data }: { data: HeatmapPoint[] }) {
  const [selected, setSelected] = useState<HeatmapPoint | null>(null)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {data.map((pt) => {
          const isSelected = selected?.date === pt.date
          return (
            <button
              key={pt.date}
              type="button"
              onClick={() => setSelected(isSelected ? null : pt)}
              title={`${pt.date}：复习 ${pt.count} 次`}
              aria-label={`${pt.date} 复习 ${pt.count} 次`}
              className={`w-3.5 h-3.5 rounded-[3px] cursor-pointer transition hover:scale-125 ${
                isSelected ? 'ring-2 ring-offset-1' : ''
              }`}
              style={{
                backgroundColor: LEVELS[levelOf(pt.count)],
                border: '1px solid var(--border-color)',
              }}
            />
          )
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
        <span>
          {selected ? `${selected.date}：复习 ${selected.count} 次` : '近 90 天复习活跃度（点击方块查看）'}
        </span>
        <div className="flex items-center gap-1">
          <span>少</span>
          {LEVELS.map((bg, i) => (
            <span
              key={i}
              className="w-3 h-3 rounded-[2px]"
              style={{ backgroundColor: bg, border: '1px solid var(--border-color)' }}
            />
          ))}
          <span>多</span>
        </div>
      </div>
    </div>
  )
}
