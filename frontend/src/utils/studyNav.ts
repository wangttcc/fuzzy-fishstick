import { getRuntimeScopeKey } from '../api/runtimeConfig'

export interface ReturnTarget {
  returnTo: string
  returnLabel: string
}

const MAX_RETURN_ENTRIES = 10

function getReturnPrefix(): string {
  return `dteacher_study_return:${getRuntimeScopeKey()}:`
}

function getActiveSessionKey(): string {
  return `dteacher_last_session_id:${getRuntimeScopeKey()}`
}

export function getStudyDraftStoragePrefix(): string {
  return `dteacher_study_draft:${getRuntimeScopeKey()}:`
}

export function clearStudyDraftBySessionId(sessionId: string): void {
  if (!sessionId) return
  try {
    localStorage.removeItem(`${getStudyDraftStoragePrefix()}${sessionId}`)
    sessionStorage.removeItem(`dteacher_study_draft:${sessionId}`)
  } catch {
    // ignore
  }
}

export const DEFAULT_RETURN_TARGET: ReturnTarget = {
  returnTo: '/',
  returnLabel: '返回学习计划',
}

export function getReturnLabelForPath(path: string): string {
  if (path.startsWith('/agent')) return '返回 D老师助教'
  if (path.startsWith('/decks')) return '返回知识题库'
  if (path.startsWith('/mistakes')) return '返回错题本'
  if (path.startsWith('/review')) return '返回自由复习'
  if (path.startsWith('/import')) return '返回智能导入'
  return '返回学习计划'
}

export function saveStudyReturnTarget(sessionId: string, target: ReturnTarget): void {
  if (!sessionId) return
  try {
    const prefix = getReturnPrefix()
    const key = `${prefix}${sessionId}`
    localStorage.setItem(key, JSON.stringify({ ...target, ts: Date.now() }))

    const entries: { key: string; ts: number }[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || !k.startsWith(prefix)) continue
      try {
        const parsed = JSON.parse(localStorage.getItem(k) || '{}')
        entries.push({ key: k, ts: typeof parsed?.ts === 'number' ? parsed.ts : 0 })
      } catch {
        entries.push({ key: k, ts: 0 })
      }
    }
    if (entries.length > MAX_RETURN_ENTRIES) {
      entries.sort((a, b) => a.ts - b.ts)
      const excess = entries.slice(0, entries.length - MAX_RETURN_ENTRIES)
      for (const e of excess) {
        localStorage.removeItem(e.key)
      }
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getStudyReturnTarget(sessionId: string | undefined, state: any): ReturnTarget {
  if (state && typeof state.returnTo === 'string' && state.returnTo.startsWith('/')) {
    const target: ReturnTarget = {
      returnTo: state.returnTo,
      returnLabel:
        typeof state.returnLabel === 'string' && state.returnLabel.trim()
          ? state.returnLabel.trim()
          : getReturnLabelForPath(state.returnTo),
    }
    if (sessionId) {
      saveStudyReturnTarget(sessionId, target)
    }
    return target
  }
  if (sessionId) {
    try {
      const raw =
        localStorage.getItem(`${getReturnPrefix()}${sessionId}`) ??
        sessionStorage.getItem(`dteacher_study_return:${sessionId}`)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ReturnTarget>
        if (typeof parsed.returnTo === 'string' && parsed.returnTo.startsWith('/')) {
          return {
            returnTo: parsed.returnTo,
            returnLabel:
              typeof parsed.returnLabel === 'string' && parsed.returnLabel.trim()
                ? parsed.returnLabel.trim()
                : getReturnLabelForPath(parsed.returnTo),
          }
        }
      }
    } catch {
      // ignore
    }
  }
  return DEFAULT_RETURN_TARGET
}

export function getActiveStudySessionId(): string | null {
  try {
    const v = localStorage.getItem(getActiveSessionKey())
    return v && v.trim() ? v.trim() : null
  } catch {
    return null
  }
}

export function setActiveStudySessionId(sessionId: string | null): void {
  try {
    const key = getActiveSessionKey()
    if (sessionId && sessionId.trim()) {
      localStorage.setItem(key, sessionId.trim())
    } else {
      localStorage.removeItem(key)
    }
    window.dispatchEvent(new Event('dteacher-active-session-changed'))
  } catch {
    // ignore
  }
}
