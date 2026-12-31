import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Shuffle,
  Play,
  Eye,
  EyeOff,
  Search,
  RotateCcw,
  Layers,
  List,
  Sparkles,
  Loader2,
  Highlighter,
  X,
} from 'lucide-react'
import { api } from '../api/client'
import { getRuntimeScopeKey } from '../api/runtimeConfig'
import type { DeckSummary, KnowledgeItemDto } from '../types'
import { getModuleView } from '../modules/registry'
import { useCompanion } from '../context/CompanionContext'
import { useOptimizeJob } from '../context/OptimizeJobContext'
import { saveStudyReturnTarget, setActiveStudySessionId } from '../utils/studyNav'

type ReviewFilter = 'all' | 'new' | 'due' | 'weak'
type ReviewViewMode = 'flashcard' | 'sheet'

interface PersistedReviewState {
  scope: string
  tag: string
  filter: ReviewFilter
  viewMode: ReviewViewMode
  searchKw: string
  syncFsrs: boolean
  cloakBold: boolean
  queueIds: string[]
  currentItemId: string | null
  flipped: boolean
  expandAll: boolean
  expandedIds: Record<string, boolean>
}

function getReviewStorageKey(): string {
  return `dteacher_review_state:${getRuntimeScopeKey()}`
}

function readPersistedReviewState(): PersistedReviewState | null {
  try {
    const raw = sessionStorage.getItem(getReviewStorageKey())
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PersistedReviewState>
    if (!parsed || typeof parsed !== 'object') return null
    const filter: ReviewFilter =
      parsed.filter === 'new' || parsed.filter === 'due' || parsed.filter === 'weak'
        ? parsed.filter
        : 'all'
    return {
      scope: typeof parsed.scope === 'string' ? parsed.scope : '',
      tag: typeof parsed.tag === 'string' ? parsed.tag : '',
      filter,
      viewMode: parsed.viewMode === 'sheet' ? 'sheet' : 'flashcard',
      searchKw: typeof parsed.searchKw === 'string' ? parsed.searchKw : '',
      syncFsrs: Boolean(parsed.syncFsrs),
      cloakBold: Boolean(parsed.cloakBold),
      queueIds: Array.isArray(parsed.queueIds)
        ? parsed.queueIds.filter((id): id is string => typeof id === 'string')
        : [],
      currentItemId: typeof parsed.currentItemId === 'string' ? parsed.currentItemId : null,
      flipped: Boolean(parsed.flipped),
      expandAll: Boolean(parsed.expandAll),
      expandedIds:
        parsed.expandedIds && typeof parsed.expandedIds === 'object' ? parsed.expandedIds : {},
    }
  } catch {
    return null
  }
}

const FILTER_OPTIONS: { id: ReviewFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'new', label: '新卡' },
  { id: 'due', label: '待复习' },
  { id: 'weak', label: '待巩固' },
]

const RATING_OPTIONS = [
  { rating: 1, label: '忘了', bg: 'var(--danger-soft)', color: 'var(--danger)' },
  { rating: 2, label: '困难', bg: 'var(--warn-soft)', color: 'var(--warn)' },
  { rating: 3, label: '良好', bg: 'var(--success-soft)', color: 'var(--success)' },
  { rating: 4, label: '简单', bg: 'var(--accent-soft)', color: 'var(--accent)' },
]

function buildFlashcardQuiz(item: KnowledgeItemDto): Record<string, any> {
  const p = item.payload ?? {}
  if (item.moduleType === 'vocab') {
    return {
      prompt: '',
      word: p.word ?? item.title,
      phonetic: p.phonetic ?? '',
      pos: p.pos ?? '',
      examples: Array.isArray(p.examples) ? p.examples : [],
    }
  }
  if (item.moduleType === 'algorithm') {
    return {
      name: p.name ?? item.title,
      difficulty: p.difficulty ?? '',
      instruction: '',
    }
  }
  if (item.moduleType === 'java_qa' || item.moduleType === 'csharp_qa') {
    return {
      question: p.question ?? item.title,
    }
  }
  return {
    prompt: p.prompt ?? item.title,
  }
}

export function ReviewPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { incrementTodayCompleted } = useCompanion()
  const { optimizingItemIds, startSingleOptimize, subscribeOptimizedItem } = useOptimizeJob()

  const returnState = location.state as { returnTo?: string; returnLabel?: string } | null
  const hasExplicitQuery =
    searchParams.has('deckId') ||
    searchParams.has('mistakesOnly') ||
    searchParams.has('tag') ||
    searchParams.has('filter')

  const savedRef = useRef<PersistedReviewState | null>(null)
  if (savedRef.current === null && !hasExplicitQuery) {
    savedRef.current = readPersistedReviewState()
  }
  const init = savedRef.current

  const initialDeckId = searchParams.get('deckId') ?? ''
  const initialMistakesOnly = searchParams.get('mistakesOnly') === '1'
  const initialTag = hasExplicitQuery
    ? searchParams.get('tag')?.trim() ?? ''
    : init?.tag ?? ''
  const initialFilterParam = searchParams.get('filter')
  const initialFilter: ReviewFilter = hasExplicitQuery
    ? initialFilterParam === 'new' || initialFilterParam === 'due' || initialFilterParam === 'weak'
      ? initialFilterParam
      : 'all'
    : init?.filter ?? 'all'
  const initialScope = hasExplicitQuery
    ? initialMistakesOnly
      ? '__mistakes__'
      : initialDeckId
    : init?.scope ?? ''

  const [decks, setDecks] = useState<DeckSummary[]>([])
  const [sourceItems, setSourceItems] = useState<KnowledgeItemDto[]>([])
  const [loadedScopeKey, setLoadedScopeKey] = useState<string>('')
  const [scope, setScope] = useState<string>(initialScope)
  const [activeTag, setActiveTag] = useState<string>(initialTag)
  const [filter, setFilter] = useState<ReviewFilter>(initialFilter)
  const [viewMode, setViewMode] = useState<ReviewViewMode>(init?.viewMode ?? 'flashcard')
  const [searchKw, setSearchKw] = useState(init?.searchKw ?? '')
  const [syncFsrs, setSyncFsrs] = useState(init?.syncFsrs ?? false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  // Flashcard state
  const [queue, setQueue] = useState<KnowledgeItemDto[]>([])
  const [index, setIndex] = useState(0)
  const [flipped, setFlipped] = useState(init?.flipped ?? false)
  const [cloakBold, setCloakBold] = useState(init?.cloakBold ?? false)

  // Sheet state
  const [expandAll, setExpandAll] = useState(init?.expandAll ?? false)
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(init?.expandedIds ?? {})

  const pendingRestoreRef = useRef<PersistedReviewState | null>(!hasExplicitQuery ? init : null)
  const criteriaKeyRef = useRef<string>('')
  const skipNextRebuildRef = useRef(false)
  const hydratedRef = useRef(false)

  useEffect(() => {
    api.getDecks().then(setDecks).catch(() => {})
  }, [])

  // Receive updated item data if optimization finishes while ReviewPage is mounted
  useEffect(() => {
    return subscribeOptimizedItem((updated) => {
      setSourceItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)))
      setQueue((prev) => prev.map((it) => (it.id === updated.id ? updated : it)))
    })
  }, [subscribeOptimizedItem])

  // Sync restored scope/tag/filter into URL if opened via bare nav link
  useEffect(() => {
    if (!hasExplicitQuery && init) {
      const next = new URLSearchParams()
      if (init.scope === '__mistakes__') next.set('mistakesOnly', '1')
      else if (init.scope) next.set('deckId', init.scope)
      if (init.tag) next.set('tag', init.tag)
      if (init.filter !== 'all') next.set('filter', init.filter)
      if (next.toString()) {
        setSearchParams(next, { replace: true })
      }
    }
  }, [])

  const expectedScopeKey = `${scope}::${activeTag}`

  useEffect(() => {
    let cancelled = false
    const reqScopeKey = `${scope}::${activeTag}`
    async function load() {
      try {
        setLoading(true)
        setError('')
        if (scope === '__mistakes__') {
          const mistakes = await api.getMistakes(activeTag || undefined)
          if (cancelled) return
          const mapped: KnowledgeItemDto[] = mistakes.map((m) => ({
            id: m.itemId,
            deckId: m.deckId,
            moduleType: m.moduleType,
            title: m.title,
            tags: m.tags ?? [],
            payload: m.payload ?? {},
            difficultyHint: 3,
            createdAt: '',
            updatedAt: '',
            memoryState: {
              state: (m.state as any) ?? 'New',
              stability: 0,
              difficulty: 0,
              elapsedDays: 0,
              scheduledDays: 0,
              reps: m.reps,
              lapses: m.lapses,
              dueAt: new Date().toISOString(),
            },
          }))
          setSourceItems(mapped)
          setLoadedScopeKey(reqScopeKey)
        } else {
          const res = await api.getItems({
            deckId: scope || undefined,
            tag: activeTag || undefined,
            pageSize: 200,
          })
          if (cancelled) return
          setSourceItems(res.items)
          setLoadedScopeKey(reqScopeKey)
        }
      } catch (e: any) {
        if (!cancelled) setError(e?.message ?? '加载复习内容失败')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [scope, activeTag])

  const filteredItems = useMemo(() => {
    const nowMs = Date.now()
    const kw = searchKw.trim().toLowerCase()
    return sourceItems.filter((it) => {
      const ms = it.memoryState
      const state = ms?.state ?? 'New'
      if (filter === 'new' && state !== 'New') return false
      if (filter === 'due' && !(state !== 'New' && ms?.dueAt && new Date(ms.dueAt).getTime() <= nowMs)) return false
      if (filter === 'weak' && !(state === 'Relearning' || (ms?.lapses ?? 0) > 0)) return false
      if (kw) {
        const hitTitle = it.title.toLowerCase().includes(kw)
        const hitPayload = JSON.stringify(it.payload ?? {}).toLowerCase().includes(kw)
        if (!hitTitle && !hitPayload) return false
      }
      return true
    })
  }, [sourceItems, filter, searchKw])

  const criteriaKey = `${scope}::${activeTag}::${filter}::${searchKw.trim().toLowerCase()}`

  // Build/restore queue only when user filter criteria change (never reset shuffle on single-card rating)
  useEffect(() => {
    if (loading || loadedScopeKey !== expectedScopeKey) return

    if (pendingRestoreRef.current) {
      const restore = pendingRestoreRef.current
      pendingRestoreRef.current = null
      criteriaKeyRef.current = criteriaKey
      hydratedRef.current = true

      const byId = new Map(filteredItems.map((it) => [it.id, it]))
      const ordered: KnowledgeItemDto[] = []
      const used = new Set<string>()
      for (const id of restore.queueIds) {
        const found = byId.get(id)
        if (found) {
          ordered.push(found)
          used.add(id)
        }
      }
      for (const it of filteredItems) {
        if (!used.has(it.id)) ordered.push(it)
      }
      const nextQueue = ordered.length > 0 ? ordered : filteredItems
      setQueue(nextQueue)
      const restoredIdx = restore.currentItemId
        ? nextQueue.findIndex((it) => it.id === restore.currentItemId)
        : 0
      setIndex(restoredIdx >= 0 ? restoredIdx : 0)
      setFlipped(restore.flipped)
      return
    }

    if (criteriaKeyRef.current !== criteriaKey || !hydratedRef.current) {
      skipNextRebuildRef.current = false
      criteriaKeyRef.current = criteriaKey
      hydratedRef.current = true
      setQueue(filteredItems)
      setIndex(0)
      setFlipped(false)
      return
    }

    if (skipNextRebuildRef.current) {
      skipNextRebuildRef.current = false
      const byId = new Map(filteredItems.map((it) => [it.id, it]))
      setQueue((prev) => prev.map((it) => byId.get(it.id) ?? it))
      return
    }

    // Same criteria: keep current queue order and update item snapshots in-place
    const byId = new Map(filteredItems.map((it) => [it.id, it]))
    setQueue((prev) => prev.map((it) => byId.get(it.id) ?? it))
  }, [loading, loadedScopeKey, expectedScopeKey, filteredItems, criteriaKey])

  const currentCard = queue[index] ?? null

  // Persist review state to sessionStorage
  useEffect(() => {
    if (!hydratedRef.current) return
    try {
      const payload: PersistedReviewState = {
        scope,
        tag: activeTag,
        filter,
        viewMode,
        searchKw,
        syncFsrs,
        cloakBold,
        queueIds: queue.map((q) => q.id),
        currentItemId: currentCard?.id ?? null,
        flipped,
        expandAll,
        expandedIds,
      }
      sessionStorage.setItem(getReviewStorageKey(), JSON.stringify(payload))
    } catch {
      // ignore
    }
  }, [
    scope,
    activeTag,
    filter,
    viewMode,
    searchKw,
    syncFsrs,
    cloakBold,
    queue,
    currentCard?.id,
    flipped,
    expandAll,
    expandedIds,
  ])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(''), 2000)
    return () => window.clearTimeout(t)
  }, [toast])

  useEffect(() => {
    if (viewMode !== 'flashcard' || !currentCard) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement | null
      const tag = el?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || el?.isContentEditable) return
      if (e.code === 'Space') {
        e.preventDefault()
        setFlipped((v) => !v)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        goNext()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        goPrev()
      } else if (syncFsrs && flipped && ['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault()
        void handleQuickRate(Number(e.key))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [viewMode, currentCard, index, queue.length, syncFsrs, flipped, busy])

  function syncUrlParams(nextScope: string, nextTag: string, nextFilter: ReviewFilter) {
    const nextParams = new URLSearchParams()
    if (nextScope === '__mistakes__') {
      nextParams.set('mistakesOnly', '1')
    } else if (nextScope) {
      nextParams.set('deckId', nextScope)
    }
    if (nextTag) nextParams.set('tag', nextTag)
    if (nextFilter !== 'all') nextParams.set('filter', nextFilter)
    setSearchParams(nextParams, { replace: true })
  }

  function handleScopeChange(nextScope: string) {
    setScope(nextScope)
    syncUrlParams(nextScope, activeTag, filter)
  }

  function handleFilterChange(nextFilter: ReviewFilter) {
    setFilter(nextFilter)
    syncUrlParams(scope, activeTag, nextFilter)
  }

  function handleClearTag() {
    setActiveTag('')
    syncUrlParams(scope, '', filter)
  }

  function handleShuffle() {
    if (queue.length <= 1) return
    const copy = [...queue]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    setQueue(copy)
    setIndex(0)
    setFlipped(false)
    setToast('已打乱顺序')
  }

  function goPrev() {
    if (queue.length === 0) return
    setIndex((i) => Math.max(0, i - 1))
    setFlipped(false)
  }

  function goNext() {
    if (queue.length === 0) return
    setIndex((i) => (i + 1 < queue.length ? i + 1 : 0))
    setFlipped(false)
  }

  function deferCard() {
    if (!currentCard || queue.length <= 1) return
    const copy = [...queue]
    const [removed] = copy.splice(index, 1)
    copy.push(removed)
    setQueue(copy)
    setIndex((i) => Math.min(i, copy.length - 1))
    setFlipped(false)
    setToast('已移至末尾稍后再看')
  }

  function stillMatchesFilter(ms: KnowledgeItemDto['memoryState']): boolean {
    const state = ms?.state ?? 'New'
    if (filter === 'new') return state === 'New'
    if (filter === 'due') return state !== 'New' && Boolean(ms?.dueAt) && new Date(ms!.dueAt).getTime() <= Date.now()
    if (filter === 'weak') return state === 'Relearning' || (ms?.lapses ?? 0) > 0
    return true
  }

  async function handleQuickRate(rating: number) {
    if (!currentCard || busy) return
    const ratedId = currentCard.id
    try {
      setBusy(true)
      const res = await api.quickReviewItem(ratedId, rating)
      const nextMs = res.memoryState ?? currentCard.memoryState
      skipNextRebuildRef.current = true
      setSourceItems((prev) =>
        prev.map((it) => (it.id === ratedId && nextMs ? { ...it, memoryState: nextMs } : it))
      )
      incrementTodayCompleted()
      setToast(`已记录 · 下次 ${res.nextIntervalText}`)

      if (!stillMatchesFilter(nextMs)) {
        // Remove rated card in-place without resetting shuffle order or jumping back to index 0
        setQueue((prev) => {
          const next = prev.filter((it) => it.id !== ratedId)
          setIndex((curIdx) => (next.length === 0 ? 0 : Math.min(curIdx, next.length - 1)))
          return next
        })
        setFlipped(false)
      } else {
        setQueue((prev) =>
          prev.map((it) => (it.id === ratedId && nextMs ? { ...it, memoryState: nextMs } : it))
        )
        goNext()
      }
    } catch (e: any) {
      setError(e?.message ?? '保存复习状态失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleOptimizeCard(item: KnowledgeItemDto) {
    if (optimizingItemIds[item.id]) return
    try {
      setError('')
      const updated = await startSingleOptimize(item)
      setSourceItems((prev) => prev.map((it) => (it.id === item.id ? updated : it)))
      setQueue((prev) => prev.map((it) => (it.id === item.id ? updated : it)))
      setToast('已优化为易背诵结构')
    } catch (e: any) {
      setError(e?.message ?? 'AI 优化失败')
    }
  }

  async function handleStartQuiz() {
    const ids = queue.slice(0, 20).map((i) => i.id)
    if (ids.length === 0) return
    try {
      setBusy(true)
      setError('')
      const res = await api.createSession({
        mode: 'Cram',
        itemIds: ids,
        updateFsrs: true,
        mistakesOnly: scope === '__mistakes__',
      })
      const currentReviewUrl = `${location.pathname}${location.search}`
      const target = { returnTo: currentReviewUrl, returnLabel: '返回自由复习' }
      saveStudyReturnTarget(res.id, target)
      setActiveStudySessionId(res.id)
      navigate(`/study/${res.id}`, { state: target })
    } catch (e: any) {
      setError(e?.message ?? '发起抽查失败')
    } finally {
      setBusy(false)
    }
  }

  function toggleSheetItem(id: string) {
    setExpandedIds((prev) => {
      const currentlyOpen = prev[id] ?? expandAll
      return { ...prev, [id]: !currentlyOpen }
    })
  }

  function handleToggleExpandAll() {
    const next = !expandAll
    setExpandAll(next)
    setExpandedIds({})
  }

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {returnState?.returnTo && (
            <button
              type="button"
              onClick={() => navigate(returnState.returnTo!)}
              className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs shrink-0"
              title={returnState.returnLabel ?? '返回'}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              返回
            </button>
          )}
          <h1 className="text-xl md:text-2xl font-extrabold dt-heading dt-page-title">自由复习</h1>
        </div>
        <div className="flex items-center gap-2">
          <div
            className="inline-flex p-0.5"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: 'var(--border-width) solid var(--border-color)',
              borderRadius: 'var(--radius-btn)',
            }}
          >
            <button
              type="button"
              onClick={() => setViewMode('flashcard')}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold cursor-pointer transition"
              style={{
                backgroundColor: viewMode === 'flashcard' ? 'var(--accent)' : 'transparent',
                color: viewMode === 'flashcard' ? 'var(--accent-text)' : 'var(--text-secondary)',
                borderRadius: 'calc(var(--radius-btn) - 2px)',
              }}
            >
              <Layers className="w-3.5 h-3.5" />
              翻卡
            </button>
            <button
              type="button"
              onClick={() => setViewMode('sheet')}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold cursor-pointer transition"
              style={{
                backgroundColor: viewMode === 'sheet' ? 'var(--accent)' : 'transparent',
                color: viewMode === 'sheet' ? 'var(--accent-text)' : 'var(--text-secondary)',
                borderRadius: 'calc(var(--radius-btn) - 2px)',
              }}
            >
              <List className="w-3.5 h-3.5" />
              速览
            </button>
          </div>
          <button
            type="button"
            disabled={busy || queue.length === 0}
            onClick={handleStartQuiz}
            className="dt-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs md:text-sm"
          >
            <Play className="w-3.5 h-3.5" />
            立即抽查
          </button>
        </div>
      </div>

      {/* Scope & Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={scope}
            onChange={(e) => handleScopeChange(e.target.value)}
            className="dt-input px-3 py-1.5 text-xs md:text-sm font-medium"
          >
            <option value="">全部卡组</option>
            <option value="__mistakes__">错题本</option>
            {decks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1">
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleFilterChange(opt.id)}
                  className="px-2.5 py-1 text-xs font-bold cursor-pointer transition"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    border: active ? '1.5px solid var(--accent)' : '1.5px solid var(--border-color)',
                    borderRadius: 'var(--radius-btn)',
                  }}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          {activeTag && (
            <button
              type="button"
              onClick={handleClearTag}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold cursor-pointer"
              style={{
                backgroundColor: 'var(--danger-soft)',
                color: 'var(--danger)',
                border: '1.5px solid var(--border-color)',
                borderRadius: 'var(--radius-btn)',
              }}
              title="点击清除标签筛选"
            >
              #{activeTag}
              <X className="w-3 h-3" />
            </button>
          )}

          {searchKw.trim() && viewMode === 'flashcard' && (
            <button
              type="button"
              onClick={() => setSearchKw('')}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
                border: '1.5px solid var(--border-color)',
                borderRadius: 'var(--radius-btn)',
              }}
              title="点击清除关键词筛选"
            >
              词：{searchKw.trim()}
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {toast && (
          <span className="text-xs font-semibold" style={{ color: 'var(--text-on-app)' }}>
            {toast}
          </span>
        )}
      </div>

      {error && (
        <div
          className="dt-panel p-3 text-sm"
          style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="dt-panel p-14 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
          加载中...
        </div>
      ) : queue.length === 0 ? (
        <div className="dt-panel p-14 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
          当前筛选下没有可复习的知识点
        </div>
      ) : viewMode === 'flashcard' && currentCard ? (
        <div className="max-w-2xl mx-auto space-y-4">
          {/* Card top meta (explicitly uses --text-on-app for dark-canvas themes like retro-pixel) */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--text-muted-on-app)' }}>
            <span className="font-mono font-bold tabular-nums" style={{ color: 'var(--text-on-app)' }}>
              {index + 1} / {queue.length}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setCloakBold((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold cursor-pointer transition"
                style={{
                  backgroundColor: cloakBold ? 'var(--accent-soft)' : 'transparent',
                  color: cloakBold ? 'var(--text-primary)' : 'var(--text-on-app)',
                  border: cloakBold ? '1px solid var(--accent)' : '1px solid transparent',
                }}
                title="遮罩关键词，点击逐个揭晓"
              >
                <Highlighter className="w-3.5 h-3.5" />
                重点挖空
              </button>
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none" style={{ color: 'var(--text-on-app)' }}>
                <input
                  type="checkbox"
                  checked={syncFsrs}
                  onChange={(e) => setSyncFsrs(e.target.checked)}
                />
                同步 FSRS
              </label>
              <button
                type="button"
                onClick={handleShuffle}
                className="inline-flex items-center gap-1 hover:opacity-100 opacity-90 cursor-pointer font-semibold"
                style={{ color: 'var(--text-on-app)' }}
                title="随机乱序"
              >
                <Shuffle className="w-3.5 h-3.5" />
                乱序
              </button>
            </div>
          </div>

          {/* Flip Card */}
          {(() => {
            const { QuizView, ReferenceView } = getModuleView(currentCard.moduleType)
            const isOptimizing = Boolean(optimizingItemIds[currentCard.id])
            return (
              <div
                onClick={() => setFlipped((v) => !v)}
                className="dt-panel p-6 md:p-8 min-h-[280px] flex flex-col justify-between cursor-pointer select-none transition"
              >
                <div className="space-y-5 min-w-0">
                  <QuizView
                    quiz={buildFlashcardQuiz(currentCard)}
                    activeQuizType="Flashcard"
                  />

                  {flipped && (
                    <div
                      className="pt-5 border-t space-y-4 select-text min-w-0"
                      style={{ borderColor: 'var(--border-color)' }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {cloakBold && (
                        <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          点击虚线遮罩词块可逐个揭晓重点
                        </div>
                      )}
                      <ReferenceView
                        payload={currentCard.payload ?? {}}
                        cloakBold={cloakBold}
                        cloakResetKey={currentCard.id}
                      />
                      <div
                        className="pt-3 border-t flex items-center justify-end"
                        style={{ borderColor: 'var(--border-color)' }}
                      >
                        <button
                          type="button"
                          disabled={isOptimizing}
                          onClick={() => void handleOptimizeCard(currentCard)}
                          className="dt-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                        >
                          {isOptimizing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--accent)' }} />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                          )}
                          {isOptimizing ? 'AI 整理记忆结构中...' : 'AI 优化为易背版'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {!flipped && (
                  <div
                    className="pt-8 text-center text-xs font-medium"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    点击卡片或按 Space 查看解析
                  </div>
                )}
              </div>
            )
          })()}

          {/* Controls */}
          {syncFsrs && flipped ? (
            <div className="grid grid-cols-4 gap-2">
              {RATING_OPTIONS.map((opt) => (
                <button
                  key={opt.rating}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleQuickRate(opt.rating)}
                  className="py-3 text-sm font-extrabold transition active:translate-y-0.5 cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: opt.bg,
                    color: opt.color,
                    border: 'var(--border-width) solid var(--border-color)',
                    borderRadius: 'var(--radius-btn)',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={index === 0}
                onClick={goPrev}
                className="dt-btn-secondary inline-flex items-center gap-1 px-3.5 py-2 text-xs md:text-sm"
              >
                <ChevronLeft className="w-4 h-4" />
                上一张
              </button>
              <button
                type="button"
                disabled={queue.length <= 1}
                onClick={deferCard}
                className="dt-btn-secondary inline-flex items-center gap-1 px-3.5 py-2 text-xs md:text-sm"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                稍后再看
              </button>
              <button
                type="button"
                onClick={goNext}
                className="dt-btn-primary inline-flex items-center gap-1 px-4 py-2 text-xs md:text-sm"
              >
                下一张
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      ) : (
        /* Study Sheet Mode */
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 absolute left-3 top-2.5" style={{ color: 'var(--text-secondary)' }} />
              <input
                value={searchKw}
                onChange={(e) => setSearchKw(e.target.value)}
                placeholder="筛选关键词..."
                className="dt-input w-full pl-9 pr-8 py-2 text-sm"
              />
              {searchKw && (
                <button
                  type="button"
                  onClick={() => setSearchKw('')}
                  className="p-1 absolute right-2 top-2 cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                  aria-label="清除关键词"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setCloakBold((v) => !v)}
              className="dt-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs shrink-0"
              style={
                cloakBold
                  ? {
                      backgroundColor: 'var(--accent-soft)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent)',
                    }
                  : undefined
              }
            >
              <Highlighter className="w-3.5 h-3.5" />
              重点挖空
            </button>
            <button
              type="button"
              onClick={handleToggleExpandAll}
              className="dt-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs shrink-0"
            >
              {expandAll ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {expandAll ? '遮罩默背' : '全部展开'}
            </button>
          </div>

          <div className="dt-panel dt-divider overflow-hidden">
            {queue.map((it, idx) => {
              const isOpen = expandedIds[it.id] ?? expandAll
              const { ReferenceView } = getModuleView(it.moduleType)
              return (
                <div key={it.id}>
                  <button
                    type="button"
                    onClick={() => toggleSheetItem(it.id)}
                    className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:opacity-90 transition"
                    aria-expanded={isOpen}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="text-xs font-mono tabular-nums shrink-0 w-6 text-right"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {idx + 1}
                      </span>
                      <span className="font-semibold text-sm truncate">{it.title}</span>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--text-secondary)' }} />
                    )}
                  </button>
                  {isOpen && (
                    <div
                      className="px-4 pb-4 pt-3 pl-4 sm:pl-13 border-t space-y-3 min-w-0 overflow-x-auto"
                      style={{
                        backgroundColor: 'var(--bg-surface-alt)',
                        borderColor: 'var(--border-color)',
                      }}
                    >
                      <ReferenceView
                        payload={it.payload ?? {}}
                        cloakBold={cloakBold}
                        cloakResetKey={it.id}
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
