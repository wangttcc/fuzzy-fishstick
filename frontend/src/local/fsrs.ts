import type { MemoryStateDto } from '../types'

export type MemoryStage = 'New' | 'Learning' | 'Review' | 'Relearning'

export interface MemorySnapshot {
  state: MemoryStage
  stability: number
  difficulty: number
  elapsedDays: number
  scheduledDays: number
  reps: number
  lapses: number
  lastReviewAt: string | null
  dueAt: string
}

const DECAY = -0.5
const FACTOR = 19.0 / 81.0
const MAX_INTERVAL_DAYS = 36500
const MIN_STABILITY = 0.01
const MS_PER_MINUTE = 60_000
const MS_PER_HOUR = 3_600_000
const MS_PER_DAY = 86_400_000

// FSRS v5 standard default weights (19 parameters).
const W = [
  0.40255, 1.18385, 3.173, 15.69105,
  7.1949, 0.5345, 1.4604, 0.0046,
  1.54575, 0.1192, 1.01925, 1.9395,
  0.11, 0.29605, 2.2698, 0.2315,
  2.9898, 0.51655, 0.6621,
]

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function roundHalfAwayFromZero(value: number): number {
  return value >= 0 ? Math.floor(value + 0.5) : Math.ceil(value - 0.5)
}

function clampDifficulty(d: number): number {
  return clamp(d, 1.0, 10.0)
}

function initStability(rating: number): number {
  return Math.max(MIN_STABILITY, W[rating - 1])
}

function initDifficulty(rating: number): number {
  const d = W[4] - Math.exp(W[5] * (rating - 1)) + 1.0
  return clampDifficulty(d)
}

function nextDifficulty(currentD: number, rating: number): number {
  const deltaD = -W[6] * (rating - 3)
  const linearDamping = (deltaD * (10.0 - currentD)) / 9.0
  const nextD = currentD + linearDamping
  const d0Easy = initDifficulty(4)
  return clampDifficulty(W[7] * d0Easy + (1.0 - W[7]) * nextD)
}

function shortTermStability(stability: number, rating: number): number {
  return Math.max(MIN_STABILITY, stability * Math.exp(W[17] * (rating - 3 + W[18])))
}

function nextRecallStability(d: number, s: number, r: number, rating: number): number {
  const hardPenalty = rating === 2 ? W[15] : 1.0
  const easyBonus = rating === 4 ? W[16] : 1.0
  const factor =
    Math.exp(W[8]) *
    (11.0 - d) *
    Math.pow(s, -W[9]) *
    (Math.exp((1.0 - r) * W[10]) - 1.0) *
    hardPenalty *
    easyBonus
  return Math.max(MIN_STABILITY, s * (1.0 + factor))
}

function nextForgetStability(d: number, s: number, r: number): number {
  const newS =
    W[11] *
    Math.pow(d, -W[12]) *
    (Math.pow(s + 1.0, W[13]) - 1.0) *
    Math.exp((1.0 - r) * W[14])
  return Math.max(MIN_STABILITY, newS)
}

export function createInitialMemoryState(now: Date = new Date()): MemorySnapshot {
  return {
    state: 'New',
    stability: 0,
    difficulty: 0,
    elapsedDays: 0,
    scheduledDays: 0,
    reps: 0,
    lapses: 0,
    lastReviewAt: null,
    dueAt: now.toISOString(),
  }
}

export function retrievability(stability: number, elapsedDays: number): number {
  if (stability <= 0) return 0
  const days = Math.max(0, elapsedDays)
  return Math.pow(1.0 + (FACTOR * days) / stability, DECAY)
}

export function nextInterval(stability: number, targetRetention = 0.9): number {
  const r = clamp(targetRetention, 0.7, 0.99)
  const s = Math.max(MIN_STABILITY, stability)
  const raw = (s / FACTOR) * (Math.pow(r, 1.0 / DECAY) - 1.0)
  return clamp(roundHalfAwayFromZero(raw), 1, MAX_INTERVAL_DAYS)
}

export function reviewMemory(
  current: MemorySnapshot | MemoryStateDto,
  rating: number,
  now: Date = new Date(),
  targetRetention = 0.9
): MemorySnapshot {
  if (rating < 1 || rating > 4) {
    throw new RangeError(`Rating must be between 1 and 4, got ${rating}.`)
  }

  const r = clamp(targetRetention, 0.7, 0.99)
  const nowMs = now.getTime()
  const elapsedDays = current.lastReviewAt
    ? Math.max(0, Math.floor((nowMs - new Date(current.lastReviewAt).getTime()) / MS_PER_DAY))
    : 0

  const reps = current.reps + 1
  const lapses = current.lapses
  const nowIso = now.toISOString()

  if (current.state === 'New') {
    const d = initDifficulty(rating)
    const s = initStability(rating)
    if (rating === 1) {
      return {
        state: 'Learning',
        stability: s,
        difficulty: d,
        elapsedDays,
        scheduledDays: 0,
        reps,
        lapses: lapses + 1,
        lastReviewAt: nowIso,
        dueAt: new Date(nowMs + 5 * MS_PER_MINUTE).toISOString(),
      }
    }
    if (rating === 2) {
      return {
        state: 'Learning',
        stability: s,
        difficulty: d,
        elapsedDays,
        scheduledDays: 0,
        reps,
        lapses,
        lastReviewAt: nowIso,
        dueAt: new Date(nowMs + 10 * MS_PER_MINUTE).toISOString(),
      }
    }
    if (rating === 3) {
      const interval = Math.max(1, nextInterval(s, r))
      return {
        state: 'Review',
        stability: s,
        difficulty: d,
        elapsedDays,
        scheduledDays: interval,
        reps,
        lapses,
        lastReviewAt: nowIso,
        dueAt: new Date(nowMs + interval * MS_PER_DAY).toISOString(),
      }
    }
    const interval = Math.max(4, nextInterval(s, r))
    return {
      state: 'Review',
      stability: s,
      difficulty: d,
      elapsedDays,
      scheduledDays: interval,
      reps,
      lapses,
      lastReviewAt: nowIso,
      dueAt: new Date(nowMs + interval * MS_PER_DAY).toISOString(),
    }
  }

  const currentD = current.difficulty > 0 ? current.difficulty : initDifficulty(3)
  const currentS = Math.max(MIN_STABILITY, current.stability > 0 ? current.stability : initStability(3))
  const newD = nextDifficulty(currentD, rating)

  if (rating === 1) {
    const ret = retrievability(currentS, elapsedDays)
    const newS =
      elapsedDays === 0
        ? shortTermStability(currentS, rating)
        : Math.min(currentS, nextForgetStability(newD, currentS, ret))
    return {
      state: 'Relearning',
      stability: Math.max(MIN_STABILITY, newS),
      difficulty: newD,
      elapsedDays,
      scheduledDays: 0,
      reps,
      lapses: lapses + 1,
      lastReviewAt: nowIso,
      dueAt: new Date(nowMs + 10 * MS_PER_MINUTE).toISOString(),
    }
  }

  if (elapsedDays === 0) {
    const shortS = shortTermStability(currentS, rating)
    const interval =
      rating === 2
        ? Math.max(1, Math.min(nextInterval(shortS, r), Math.max(1, current.scheduledDays)))
        : rating === 3
        ? Math.max(1, nextInterval(shortS, r))
        : Math.max(2, nextInterval(shortS, r))

    const stayLearning =
      rating === 2 && (current.state === 'Learning' || current.state === 'Relearning')

    return {
      state: stayLearning ? current.state : 'Review',
      stability: shortS,
      difficulty: newD,
      elapsedDays,
      scheduledDays: stayLearning ? 0 : interval,
      reps,
      lapses,
      lastReviewAt: nowIso,
      dueAt: new Date(
        nowMs + (stayLearning ? 10 * MS_PER_MINUTE : interval * MS_PER_DAY)
      ).toISOString(),
    }
  }

  const ret = retrievability(currentS, elapsedDays)
  const sHard = nextRecallStability(newD, currentS, ret, 2)
  const sGood = nextRecallStability(newD, currentS, ret, 3)
  const sEasy = nextRecallStability(newD, currentS, ret, 4)

  const hardInterval = Math.max(1, nextInterval(sHard, r))
  const goodInterval = Math.max(hardInterval + 1, nextInterval(sGood, r))
  const easyInterval = Math.max(goodInterval + 1, nextInterval(sEasy, r))

  const finalS = rating === 2 ? sHard : rating === 3 ? sGood : sEasy
  const finalInterval = rating === 2 ? hardInterval : rating === 3 ? goodInterval : easyInterval

  return {
    state: 'Review',
    stability: Math.max(MIN_STABILITY, finalS),
    difficulty: newD,
    elapsedDays,
    scheduledDays: finalInterval,
    reps,
    lapses,
    lastReviewAt: nowIso,
    dueAt: new Date(nowMs + finalInterval * MS_PER_DAY).toISOString(),
  }
}

export function suggestRating(score: number, hintUsedCount: number, durationMs = 0): number {
  if (score < 0.45 || hintUsedCount >= 3) return 1
  if (score < 0.75 || hintUsedCount >= 1) return 2
  if (score >= 0.95 && hintUsedCount === 0 && (durationMs <= 0 || durationMs <= 20_000)) return 4
  return 3
}

export function formatInterval(spanMs: number): string {
  const totalMinutes = spanMs / MS_PER_MINUTE
  if (totalMinutes < 60) {
    const mins = Math.max(1, Math.round(totalMinutes))
    return `${mins}分钟`
  }
  const totalHours = spanMs / MS_PER_HOUR
  if (totalHours < 24) {
    const hours = Math.max(1, Math.round(totalHours))
    return `${hours}小时`
  }
  const totalDays = spanMs / MS_PER_DAY
  if (totalDays < 30) {
    const days = Math.max(1, Math.round(totalDays))
    return `${days}天`
  }
  if (totalDays < 365) {
    const months = Math.round((totalDays / 30.0) * 10) / 10
    return `${months}个月`
  }
  const years = Math.round((totalDays / 365.0) * 10) / 10
  return `${years}年`
}

export function previewIntervals(
  current: MemorySnapshot | MemoryStateDto,
  now: Date = new Date(),
  targetRetention = 0.9
): Record<string, string> {
  const result: Record<string, string> = {}
  const nowMs = now.getTime()
  for (let rating = 1; rating <= 4; rating++) {
    const next = reviewMemory(current, rating, now, targetRetention)
    result[String(rating)] = formatInterval(new Date(next.dueAt).getTime() - nowMs)
  }
  return result
}
