import type { KnowledgeItemDto, SettingsResponse } from '../types'
import { buildSeedData, type LocalDeck } from './seedData'

export type { LocalDeck }

export interface LocalReviewLog {
  id: string
  sessionId: string
  itemId: string
  quizType: string
  promptSnapshot: string
  userAnswer: string
  hintUsedCount: number
  suggestedRating: number
  finalRating: number
  score: number | null
  isSelfEvalFallback: boolean
  missedPoints?: string[]
  durationMs: number
  reviewedAt: string
}

export interface LocalSession {
  id: string
  mode: string
  deckId?: string | null
  updateFsrs: boolean
  mistakesOnly?: boolean
  queueItemIds: string[]
  completedCount: number
  createdAt: string
  finishedAt?: string | null
}

export type LocalPreferences = SettingsResponse['preferences']

const DB_NAME = 'dteacher_local_db'
const DB_VERSION = 1
const LS_FALLBACK_KEY = 'dteacher_local_db_fallback_v1'

const DEFAULT_PREFERENCES: LocalPreferences = {
  dailyNewLimit: 20,
  targetRetention: 0.9,
  useReasonerForFollowup: false,
  enableTts: true,
}

type StoreName = 'kv' | 'decks' | 'items' | 'reviewLogs' | 'sessions'

interface FallbackData {
  kv: Record<string, any>
  decks: LocalDeck[]
  items: KnowledgeItemDto[]
  reviewLogs: LocalReviewLog[]
  sessions: LocalSession[]
}

let dbPromise: Promise<IDBDatabase | null> | null = null
let initPromise: Promise<void> | null = null
let useFallback = false

function readFallback(): FallbackData {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FallbackData>
      return {
        kv: parsed.kv ?? {},
        decks: Array.isArray(parsed.decks) ? parsed.decks : [],
        items: Array.isArray(parsed.items) ? parsed.items : [],
        reviewLogs: Array.isArray(parsed.reviewLogs) ? parsed.reviewLogs : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      }
    }
  } catch {
    // ignore
  }
  return { kv: {}, decks: [], items: [], reviewLogs: [], sessions: [] }
}

function writeFallback(data: FallbackData): void {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(data))
  } catch {
    // ignore
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      useFallback = true
      resolve(null)
      return
    }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv')
        if (!db.objectStoreNames.contains('decks')) db.createObjectStore('decks', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('reviewLogs')) db.createObjectStore('reviewLogs', { keyPath: 'id' })
        if (!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions', { keyPath: 'id' })
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => {
        useFallback = true
        resolve(null)
      }
    } catch {
      useFallback = true
      resolve(null)
    }
  })
  return dbPromise
}

function txPromise<T>(
  db: IDBDatabase,
  storeName: StoreName,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    const store = tx.objectStore(storeName)
    const req = fn(store)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function getKv<T>(key: string): Promise<T | undefined> {
  const db = await openDb()
  if (!db || useFallback) return readFallback().kv[key] as T | undefined
  return txPromise<T | undefined>(db, 'kv', 'readonly', (s) => s.get(key))
}

async function setKv<T>(key: string, value: T): Promise<void> {
  const db = await openDb()
  if (!db || useFallback) {
    const data = readFallback()
    data.kv[key] = value
    writeFallback(data)
    return
  }
  await txPromise(db, 'kv', 'readwrite', (s) => s.put(value, key))
}

export async function ensureInitialized(): Promise<void> {
  if (initPromise) return initPromise
  initPromise = (async () => {
    const seeded = await getKv<boolean>('seeded')
    if (seeded) return
    const existing = await listDecksRaw()
    if (existing.length === 0) {
      const seed = buildSeedData(new Date())
      for (const deck of seed.decks) await putDeck(deck)
      for (const item of seed.items) await putItem(item)
    }
    await setKv('seeded', true)
  })()
  return initPromise
}

async function listDecksRaw(): Promise<LocalDeck[]> {
  const db = await openDb()
  if (!db || useFallback) return readFallback().decks
  return txPromise<LocalDeck[]>(db, 'decks', 'readonly', (s) => s.getAll())
}

export async function listDecks(): Promise<LocalDeck[]> {
  await ensureInitialized()
  return (await listDecksRaw()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  )
}

export async function putDeck(deck: LocalDeck): Promise<void> {
  const db = await openDb()
  if (!db || useFallback) {
    const data = readFallback()
    const idx = data.decks.findIndex((d) => d.id === deck.id)
    if (idx >= 0) data.decks[idx] = deck
    else data.decks.push(deck)
    writeFallback(data)
    return
  }
  await txPromise(db, 'decks', 'readwrite', (s) => s.put(deck))
}

export async function deleteDeckCascade(deckId: string): Promise<void> {
  await ensureInitialized()
  const items = (await listItems()).filter((i) => i.deckId === deckId)
  const itemIds = new Set(items.map((i) => i.id))

  const db = await openDb()
  if (!db || useFallback) {
    const data = readFallback()
    data.decks = data.decks.filter((d) => d.id !== deckId)
    data.items = data.items.filter((i) => i.deckId !== deckId)
    data.reviewLogs = data.reviewLogs.filter((l) => !itemIds.has(l.itemId))
    writeFallback(data)
    return
  }

  const logs = await listReviewLogs()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['decks', 'items', 'reviewLogs'], 'readwrite')
    tx.objectStore('decks').delete(deckId)
    const itemStore = tx.objectStore('items')
    for (const item of items) {
      itemStore.delete(item.id)
    }
    const logStore = tx.objectStore('reviewLogs')
    for (const log of logs) {
      if (itemIds.has(log.itemId)) {
        logStore.delete(log.id)
      }
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('级联删除失败'))
    tx.onabort = () => reject(tx.error ?? new Error('级联删除已中止'))
  })
}

export async function listItems(): Promise<KnowledgeItemDto[]> {
  await ensureInitialized()
  const db = await openDb()
  const all =
    !db || useFallback
      ? readFallback().items
      : await txPromise<KnowledgeItemDto[]>(db, 'items', 'readonly', (s) => s.getAll())
  return all.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
}

export async function getItem(id: string): Promise<KnowledgeItemDto | undefined> {
  await ensureInitialized()
  const db = await openDb()
  if (!db || useFallback) return readFallback().items.find((i) => i.id === id)
  return txPromise<KnowledgeItemDto | undefined>(db, 'items', 'readonly', (s) => s.get(id))
}

export async function putItem(item: KnowledgeItemDto): Promise<void> {
  const db = await openDb()
  if (!db || useFallback) {
    const data = readFallback()
    const idx = data.items.findIndex((i) => i.id === item.id)
    if (idx >= 0) data.items[idx] = item
    else data.items.push(item)
    writeFallback(data)
    return
  }
  await txPromise(db, 'items', 'readwrite', (s) => s.put(item))
}

export async function deleteItemCascade(itemId: string): Promise<void> {
  await ensureInitialized()
  const db = await openDb()
  if (!db || useFallback) {
    const data = readFallback()
    data.items = data.items.filter((i) => i.id !== itemId)
    data.reviewLogs = data.reviewLogs.filter((l) => l.itemId !== itemId)
    writeFallback(data)
    return
  }
  await txPromise(db, 'items', 'readwrite', (s) => s.delete(itemId))
  const logs = await listReviewLogs()
  for (const log of logs) {
    if (log.itemId === itemId) {
      await txPromise(db, 'reviewLogs', 'readwrite', (s) => s.delete(log.id))
    }
  }
}

export async function listReviewLogs(): Promise<LocalReviewLog[]> {
  await ensureInitialized()
  const db = await openDb()
  const all =
    !db || useFallback
      ? readFallback().reviewLogs
      : await txPromise<LocalReviewLog[]>(db, 'reviewLogs', 'readonly', (s) => s.getAll())
  return all.sort((a, b) => new Date(b.reviewedAt).getTime() - new Date(a.reviewedAt).getTime())
}

export async function addReviewLog(log: LocalReviewLog): Promise<void> {
  await ensureInitialized()
  const db = await openDb()
  if (!db || useFallback) {
    const data = readFallback()
    data.reviewLogs.push(log)
    writeFallback(data)
    return
  }
  await txPromise(db, 'reviewLogs', 'readwrite', (s) => s.put(log))
}

export async function getSession(id: string): Promise<LocalSession | undefined> {
  await ensureInitialized()
  const db = await openDb()
  if (!db || useFallback) return readFallback().sessions.find((s) => s.id === id)
  return txPromise<LocalSession | undefined>(db, 'sessions', 'readonly', (s) => s.get(id))
}

export async function listSessions(): Promise<LocalSession[]> {
  await ensureInitialized()
  const db = await openDb()
  if (!db || useFallback) return readFallback().sessions
  return txPromise<LocalSession[]>(db, 'sessions', 'readonly', (s) => s.getAll())
}

export async function putSession(session: LocalSession): Promise<void> {
  await ensureInitialized()
  const db = await openDb()
  if (!db || useFallback) {
    const data = readFallback()
    const idx = data.sessions.findIndex((s) => s.id === session.id)
    if (idx >= 0) data.sessions[idx] = session
    else data.sessions.push(session)
    writeFallback(data)
    return
  }
  await txPromise(db, 'sessions', 'readwrite', (s) => s.put(session))
}

export async function getPreferences(): Promise<LocalPreferences> {
  await ensureInitialized()
  const saved = await getKv<Partial<LocalPreferences>>('preferences')
  return { ...DEFAULT_PREFERENCES, ...(saved ?? {}) }
}

export async function savePreferences(patch: Partial<LocalPreferences>): Promise<LocalPreferences> {
  const cur = await getPreferences()
  const next: LocalPreferences = { ...cur, ...patch }
  await setKv('preferences', next)
  return next
}

export async function getStudyPlanRaw(): Promise<unknown> {
  await ensureInitialized()
  return getKv<unknown>('study_plan')
}

export async function saveStudyPlanRaw(plan: unknown): Promise<void> {
  await ensureInitialized()
  await setKv('study_plan', plan)
}
