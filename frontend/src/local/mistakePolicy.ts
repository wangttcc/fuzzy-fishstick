import type { MemoryStage } from './fsrs'

export const REQUIRED_CONSECUTIVE_MASTERIES = 2

export interface ReviewHistoryEntry {
  finalRating: number
  score: number | null
  isSelfEvalFallback: boolean
  reviewedAt: string
}

export interface MistakeStatus {
  isActiveMistake: boolean
  consecutiveMasteryCount: number
  requiredConsecutiveMasteries: number
  historicalMistakeCount: number
  lastRating: number | null
  lastScore: number | null
  lastReviewedAt: string | null
}

export function isMasteryPass(log: ReviewHistoryEntry): boolean {
  return log.finalRating >= 3 && (log.isSelfEvalFallback || log.score === null || log.score >= 0.75)
}

export function isMistakeReview(log: ReviewHistoryEntry): boolean {
  return log.finalRating === 1 || log.finalRating === 2 || (!log.isSelfEvalFallback && log.score !== null && log.score < 0.6)
}

export function evaluateMistakeStatus(
  state: MemoryStage,
  lapses: number,
  logsNewestFirst: ReviewHistoryEntry[]
): MistakeStatus {
  const historicalMistakeCount = logsNewestFirst.filter(isMistakeReview).length
  const hasEverMistaken = lapses > 0 || state === 'Relearning' || historicalMistakeCount > 0

  let consecutiveMasteryCount = 0
  for (const log of logsNewestFirst) {
    if (isMasteryPass(log)) consecutiveMasteryCount++
    else break
  }

  const isActiveMistake = hasEverMistaken && consecutiveMasteryCount < REQUIRED_CONSECUTIVE_MASTERIES
  const latest = logsNewestFirst.length > 0 ? logsNewestFirst[0] : null

  return {
    isActiveMistake,
    consecutiveMasteryCount,
    requiredConsecutiveMasteries: REQUIRED_CONSECUTIVE_MASTERIES,
    historicalMistakeCount,
    lastRating: latest ? latest.finalRating : null,
    lastScore: latest ? latest.score : null,
    lastReviewedAt: latest ? latest.reviewedAt : null,
  }
}
