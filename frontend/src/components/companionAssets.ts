import type { CompanionMood } from '../context/CompanionContext'
import type { CompanionMode } from '../context/ThemeContext'

export const MOOD_LABELS: Record<CompanionMood, string> = {
  idle: '伴学中',
  focusing: '专注笔记中',
  cheering: '元气欢呼！',
  thinking: '思考引导中',
  sleeping: '小憩打瞌睡',
}

export function getCompanionImage(companion: CompanionMode, mood: CompanionMood): string {
  const folder = companion === 'ink-whale' ? 'chibi-whale' : 'whale'
  const file =
    mood === 'cheering' || mood === 'thinking' || mood === 'sleeping'
      ? `${mood}.jpg`
      : 'studying.jpg'
  return `/companions/${folder}/${file}`
}

export function getCompanionDisplayName(companion: CompanionMode): string {
  return companion === 'ink-whale' ? 'Q版小鲸鱼' : '鲸鱼娘'
}
