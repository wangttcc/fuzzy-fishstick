import type { MemoryStage } from './fsrs'

export interface QueueCandidate {
  itemId: string
  deckId: string
  state: MemoryStage
  dueAt: string
  lastReviewAt: string | null
  createdAt: string
  lapses: number
  lastFinalRating: number | null
}

export function buildStudyQueue(
  candidates: QueueCandidate[],
  mode: string,
  dailyNewLimit: number,
  limit: number | undefined | null,
  now: Date = new Date()
): string[] {
  if (candidates.length === 0) return []
  const nowMs = now.getTime()

  let ordered: QueueCandidate[]
  if (mode === 'Cram') {
    ordered = [...candidates].sort((a, b) => {
      if (b.lapses !== a.lapses) return b.lapses - a.lapses
      const aOne = a.lastFinalRating === 1 ? 1 : 0
      const bOne = b.lastFinalRating === 1 ? 1 : 0
      if (bOne !== aOne) return bOne - aOne
      const aLast = a.lastReviewAt ? new Date(a.lastReviewAt).getTime() : 0
      const bLast = b.lastReviewAt ? new Date(b.lastReviewAt).getTime() : 0
      if (aLast !== bLast) return aLast - bLast
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    })
  } else {
    const seen = new Set<string>()
    const queue: QueueCandidate[] = []

    const due = candidates
      .filter((c) => c.state !== 'New' && new Date(c.dueAt).getTime() <= nowMs)
      .sort((a, b) => {
        const aRe = a.state === 'Relearning' ? 1 : 0
        const bRe = b.state === 'Relearning' ? 1 : 0
        if (bRe !== aRe) return bRe - aRe
        if (b.lapses !== a.lapses) return b.lapses - a.lapses
        return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()
      })

    for (const item of due) {
      if (!seen.has(item.itemId)) {
        seen.add(item.itemId)
        queue.push(item)
      }
    }

    const risk = candidates
      .filter((c) => c.state === 'Relearning' || c.lastFinalRating === 1)
      .sort((a, b) => {
        if (b.lapses !== a.lapses) return b.lapses - a.lapses
        const aLast = a.lastReviewAt ? new Date(a.lastReviewAt).getTime() : 0
        const bLast = b.lastReviewAt ? new Date(b.lastReviewAt).getTime() : 0
        return bLast - aLast
      })

    for (const item of risk) {
      if (!seen.has(item.itemId)) {
        seen.add(item.itemId)
        queue.push(item)
      }
    }

    const newCap = Math.max(0, dailyNewLimit)
    const newItems = candidates
      .filter((c) => c.state === 'New')
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .slice(0, newCap)

    for (const item of newItems) {
      if (!seen.has(item.itemId)) {
        seen.add(item.itemId)
        queue.push(item)
      }
    }

    ordered = queue
  }

  const finalList = limit && limit > 0 ? ordered.slice(0, limit) : ordered
  return finalList.map((c) => c.itemId)
}
