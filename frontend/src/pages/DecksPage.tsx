import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Plus,
  Trash2,
  Sparkles,
  Search,
  AlertTriangle,
  Settings,
  ChevronDown,
  ChevronUp,
  BookOpen,
  Play,
  Pencil,
  Check,
  X,
  Bot,
  Loader2,
} from 'lucide-react'
import { api } from '../api/client'
import type { DeckSummary, KnowledgeItemDto, LearningModuleMeta } from '../types'
import { getModuleView } from '../modules/registry'

type StateFilter = 'all' | 'new' | 'review' | 'weak'

const STATE_LABELS: Record<string, { label: string; bg: string; color: string }> = {
  New: { label: '新卡', bg: 'var(--accent-soft)', color: 'var(--accent)' },
  Learning: { label: '学习中', bg: 'var(--warn-soft)', color: 'var(--warn)' },
  Review: { label: '复习中', bg: 'var(--success-soft)', color: 'var(--success)' },
  Relearning: { label: '待巩固', bg: 'var(--danger-soft)', color: 'var(--danger)' },
}

const STATE_FILTERS: { id: StateFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'new', label: '新卡' },
  { id: 'review', label: '复习中' },
  { id: 'weak', label: '待巩固' },
]

interface DecksDraft {
  selectedDeckId: string
  keyword: string
  showNewDeck: boolean
  deckName: string
  deckDesc: string
  deckMod: string
}

const DECKS_DRAFT_KEY = 'dteacher_decks_draft'

function readDecksDraft(): DecksDraft {
  const fallback: DecksDraft = {
    selectedDeckId: '',
    keyword: '',
    showNewDeck: false,
    deckName: '',
    deckDesc: '',
    deckMod: 'vocab',
  }
  try {
    const raw = sessionStorage.getItem(DECKS_DRAFT_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<DecksDraft>
    return {
      selectedDeckId: typeof parsed.selectedDeckId === 'string' ? parsed.selectedDeckId : '',
      keyword: typeof parsed.keyword === 'string' ? parsed.keyword : '',
      showNewDeck: Boolean(parsed.showNewDeck),
      deckName: typeof parsed.deckName === 'string' ? parsed.deckName : '',
      deckDesc: typeof parsed.deckDesc === 'string' ? parsed.deckDesc : '',
      deckMod: typeof parsed.deckMod === 'string' && parsed.deckMod ? parsed.deckMod : 'vocab',
    }
  } catch {
    return fallback
  }
}

interface EditState {
  itemId: string
  moduleType: string
  title: string
  tagsText: string
  fields: Record<string, string>
}

function buildEditState(item: KnowledgeItemDto): EditState {
  const p = item.payload ?? {}
  const fields: Record<string, string> = {}
  if (item.moduleType === 'vocab') {
    fields.word = p.word ?? item.title
    fields.phonetic = p.phonetic ?? ''
    fields.pos = p.pos ?? ''
    fields.meaningZh = p.meaningZh ?? ''
    fields.rootsAffixes = p.rootsAffixes ?? ''
    fields.examples = Array.isArray(p.examples) ? p.examples.join('\n') : ''
  } else if (item.moduleType === 'java_qa' || item.moduleType === 'csharp_qa') {
    fields.question = p.question ?? item.title
    fields.mnemonic = p.mnemonic ?? ''
    fields.answerSummary = p.answerSummary ?? ''
    fields.rubricPoints = Array.isArray(p.rubricPoints)
      ? p.rubricPoints.map((r: any) => `${r.key ?? ''}: ${r.description ?? ''}`).join('\n')
      : ''
    fields.pitfalls = Array.isArray(p.pitfalls) ? p.pitfalls.join('\n') : ''
    fields.codeSnippet = p.codeSnippet ?? ''
  } else if (item.moduleType === 'algorithm') {
    fields.name = p.name ?? item.title
    fields.difficulty = p.difficulty ?? ''
    fields.pattern = p.pattern ?? ''
    fields.timeComplexity = p.timeComplexity ?? ''
    fields.spaceComplexity = p.spaceComplexity ?? ''
    fields.coreIdea = p.coreIdea ?? ''
    fields.edgeCases = Array.isArray(p.edgeCases) ? p.edgeCases.join('\n') : ''
    fields.templateCode = p.templateCode ?? ''
  } else {
    fields.prompt = p.prompt ?? item.title
    fields.mnemonic = p.mnemonic ?? ''
    fields.answer = p.answer ?? ''
    fields.keyPoints = Array.isArray(p.keyPoints) ? p.keyPoints.join('\n') : ''
    fields.notes = p.notes ?? ''
  }

  return {
    itemId: item.id,
    moduleType: item.moduleType,
    title: item.title,
    tagsText: (item.tags ?? []).join(', '),
    fields,
  }
}

function buildUpdatedPayload(original: Record<string, any>, edit: EditState): Record<string, any> {
  const f = edit.fields
  const splitLines = (s: string) =>
    s
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean)

  if (edit.moduleType === 'vocab') {
    return {
      ...original,
      word: f.word.trim(),
      phonetic: f.phonetic.trim(),
      pos: f.pos.trim(),
      meaningZh: f.meaningZh.trim(),
      rootsAffixes: f.rootsAffixes.trim(),
      examples: splitLines(f.examples),
    }
  }
  if (edit.moduleType === 'java_qa' || edit.moduleType === 'csharp_qa') {
    const rubricPoints = splitLines(f.rubricPoints).map((line, i) => {
      const idx = line.indexOf(':')
      const cnIdx = line.indexOf('：')
      const splitAt = idx >= 0 && (cnIdx < 0 || idx < cnIdx) ? idx : cnIdx
      if (splitAt > 0) {
        return { key: line.slice(0, splitAt).trim(), description: line.slice(splitAt + 1).trim(), weight: 1 }
      }
      return { key: `要点${i + 1}`, description: line, weight: 1 }
    })
    return {
      ...original,
      question: f.question.trim(),
      mnemonic: (f.mnemonic ?? '').trim(),
      answerSummary: f.answerSummary.trim(),
      rubricPoints,
      pitfalls: splitLines(f.pitfalls),
      codeSnippet: f.codeSnippet,
    }
  }
  if (edit.moduleType === 'algorithm') {
    return {
      ...original,
      name: f.name.trim(),
      difficulty: f.difficulty.trim(),
      pattern: f.pattern.trim(),
      timeComplexity: f.timeComplexity.trim(),
      spaceComplexity: f.spaceComplexity.trim(),
      coreIdea: f.coreIdea.trim(),
      edgeCases: splitLines(f.edgeCases),
      templateCode: f.templateCode,
    }
  }
  return {
    ...original,
    prompt: f.prompt.trim(),
    mnemonic: (f.mnemonic ?? '').trim(),
    answer: f.answer.trim(),
    keyPoints: splitLines(f.keyPoints),
    notes: f.notes.trim(),
  }
}

export function DecksPage() {
  const navigate = useNavigate()
  const initialDraftRef = useRef<DecksDraft | null>(null)
  if (!initialDraftRef.current) {
    initialDraftRef.current = readDecksDraft()
  }

  const [decks, setDecks] = useState<DeckSummary[]>([])
  const [modules, setModules] = useState<LearningModuleMeta[]>([])
  const [selectedDeckId, setSelectedDeckId] = useState<string>(initialDraftRef.current.selectedDeckId)
  const [items, setItems] = useState<KnowledgeItemDto[]>([])
  const [keyword, setKeyword] = useState(initialDraftRef.current.keyword)
  const [stateFilter, setStateFilter] = useState<StateFilter>('all')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [editState, setEditState] = useState<EditState | null>(null)
  const [savingEdit, setSavingEdit] = useState(false)
  const [optimizingId, setOptimizingId] = useState<string | null>(null)
  const [batchOptimizing, setBatchOptimizing] = useState<{ done: number; total: number } | null>(null)
  const batchCancelRef = useRef(false)
  const [busySession, setBusySession] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  // New deck form
  const [showNewDeck, setShowNewDeck] = useState(initialDraftRef.current.showNewDeck)
  const [deckName, setDeckName] = useState(initialDraftRef.current.deckName)
  const [deckDesc, setDeckDesc] = useState(initialDraftRef.current.deckDesc)
  const [deckMod, setDeckMod] = useState(initialDraftRef.current.deckMod)

  useEffect(() => {
    try {
      const draft: DecksDraft = {
        selectedDeckId,
        keyword,
        showNewDeck,
        deckName,
        deckDesc,
        deckMod,
      }
      sessionStorage.setItem(DECKS_DRAFT_KEY, JSON.stringify(draft))
    } catch {
      // ignore
    }
  }, [selectedDeckId, keyword, showNewDeck, deckName, deckDesc, deckMod])

  async function refreshDecks(preferredDeckId?: string) {
    const [dk, md] = await Promise.all([api.getDecks(), api.getModules()])
    setDecks(dk)
    setModules(md)
    setSelectedDeckId((current) => {
      const candidate = preferredDeckId !== undefined ? preferredDeckId : current
      if (candidate && dk.some((d) => d.id === candidate)) return candidate
      return dk[0]?.id ?? ''
    })
  }

  async function refreshItems(deckId: string, kw = keyword) {
    if (!deckId) {
      setItems([])
      return
    }
    const res = await api.getItems({ deckId, keyword: kw || undefined, pageSize: 200 })
    setItems(res.items)
  }

  useEffect(() => {
    refreshDecks().catch((e) => setError(e.message))
  }, [])

  useEffect(() => {
    setExpandedId(null)
    setEditState(null)
    if (!selectedDeckId) {
      setItems([])
      return
    }
    refreshItems(selectedDeckId).catch((e) => setError(e.message))
  }, [selectedDeckId])

  const displayedItems = useMemo(() => {
    return items.filter((it) => {
      const st = it.memoryState?.state ?? 'New'
      if (stateFilter === 'new') return st === 'New'
      if (stateFilter === 'review') return st === 'Review' || st === 'Learning'
      if (stateFilter === 'weak') return st === 'Relearning' || (it.memoryState?.lapses ?? 0) > 0
      return true
    })
  }, [items, stateFilter])

  async function handleCreateDeck() {
    if (!deckName.trim()) return
    try {
      setError('')
      const created = await api.createDeck({
        name: deckName.trim(),
        description: deckDesc.trim(),
        moduleType: deckMod,
        dailyNewLimit: 20,
        targetRetention: 0.9,
      })
      setDeckName('')
      setDeckDesc('')
      setShowNewDeck(false)
      await refreshDecks(created.id)
      setMessage('卡组已创建')
    } catch (e: any) {
      setError(e.message)
    }
  }

  async function handleDeleteDeck(id: string) {
    if (!confirm('确定删除该卡组及其下所有知识点吗？')) return
    try {
      setError('')
      await api.deleteDeck(id)
      await refreshDecks(selectedDeckId === id ? '' : selectedDeckId)
    } catch (e: any) {
      setError(e.message ?? '删除卡组失败')
    }
  }

  async function handleDeleteItem(id: string) {
    try {
      setError('')
      await api.deleteItem(id)
      if (expandedId === id) setExpandedId(null)
      if (editState?.itemId === id) setEditState(null)
      await refreshItems(selectedDeckId)
      await refreshDecks()
    } catch (e: any) {
      setError(e.message ?? '删除知识点失败')
    }
  }

  async function handleStartDeckQuiz() {
    if (!selectedDeckId || busySession) return
    try {
      setBusySession(true)
      setError('')
      const res = await api.createSession({ mode: 'Daily', deckId: selectedDeckId })
      navigate(`/study/${res.id}`)
    } catch (e: any) {
      setError(e.message ?? '创建抽查会话失败')
    } finally {
      setBusySession(false)
    }
  }

  async function handleOptimizeItem(item: KnowledgeItemDto) {
    if (optimizingId || batchOptimizing) return
    try {
      setOptimizingId(item.id)
      setError('')
      setMessage('')
      const updated = await api.optimizeItemMemory(item.id)
      setItems((prev) => prev.map((it) => (it.id === item.id ? updated : it)))
      setMessage(`已将「${item.title}」优化为易背诵结构`)
    } catch (e: any) {
      setError(e?.message ?? 'AI 优化失败')
    } finally {
      setOptimizingId(null)
    }
  }

  async function handleBatchOptimizeDeck() {
    if (batchOptimizing || optimizingId || items.length === 0) return
    const ok = confirm(`确定要调用 DeepSeek 将当前卡组的 ${items.length} 张卡片全部优化为易背版（含记忆口诀与分层要点）吗？预计需要数十秒。`)
    if (!ok) return

    const targets = [...items]
    batchCancelRef.current = false
    setError('')
    setMessage('')
    setBatchOptimizing({ done: 0, total: targets.length })

    let cursor = 0
    let succeeded = 0
    let failed = 0
    let firstError = ''

    const worker = async () => {
      while (!batchCancelRef.current) {
        const idx = cursor++
        if (idx >= targets.length) break
        const target = targets[idx]
        try {
          const updated = await api.optimizeItemMemory(target.id)
          succeeded++
          setItems((prev) => prev.map((it) => (it.id === target.id ? updated : it)))
        } catch (e: any) {
          failed++
          if (!firstError) firstError = e?.message ?? '未知错误'
        } finally {
          setBatchOptimizing((prev) => (prev ? { ...prev, done: prev.done + 1 } : null))
        }
      }
    }

    await Promise.all([worker(), worker()])
    const cancelled = batchCancelRef.current
    setBatchOptimizing(null)

    if (cancelled) {
      setMessage(`已取消批量优化：已完成 ${succeeded} 条${failed > 0 ? `，失败 ${failed} 条` : ''}`)
    } else if (failed > 0) {
      setMessage(`批量优化完成：成功 ${succeeded} 条，失败 ${failed} 条`)
      if (firstError) setError(`部分卡片优化失败：${firstError}`)
    } else {
      setMessage(`批量优化完成：已成功优化全部 ${succeeded} 张卡片`)
    }
  }

  async function handleSaveEdit(original: KnowledgeItemDto) {
    if (!editState || savingEdit) return
    try {
      setSavingEdit(true)
      setError('')
      const tags = editState.tagsText
        .split(/[,，]/)
        .map((t) => t.trim())
        .filter(Boolean)
      const payload = buildUpdatedPayload(original.payload ?? {}, editState)
      const updated = await api.updateItem(original.id, {
        title: editState.title.trim() || original.title,
        tags,
        payload,
      })
      setItems((prev) => prev.map((it) => (it.id === original.id ? updated : it)))
      setEditState(null)
      setMessage('知识点已更新')
    } catch (e: any) {
      setError(e.message ?? '保存修改失败')
    } finally {
      setSavingEdit(false)
    }
  }

  function setEditField(key: string, value: string) {
    setEditState((prev) => (prev ? { ...prev, fields: { ...prev.fields, [key]: value } } : prev))
  }

  const selectedDeck = decks.find((d) => d.id === selectedDeckId)

  return (
    <div className="space-y-4 md:space-y-5">
      {/* Mobile Quick Entries */}
      <div className="md:hidden grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => navigate('/agent')}
          className="dt-btn-secondary py-2.5 px-2 text-xs font-bold inline-flex items-center justify-center gap-1"
        >
          <Bot className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <span className="truncate">D老师助教</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/mistakes')}
          className="dt-btn-secondary py-2.5 px-2 text-xs font-bold inline-flex items-center justify-center gap-1"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--warn)' }} />
          <span className="truncate">错题本</span>
        </button>
        <button
          type="button"
          onClick={() => navigate('/settings')}
          className="dt-btn-secondary py-2.5 px-2 text-xs font-bold inline-flex items-center justify-center gap-1"
        >
          <Settings className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <span className="truncate">设置</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl md:text-2xl font-extrabold dt-heading dt-page-title">知识题库</h1>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => navigate('/import')}
            className="dt-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs md:text-sm"
          >
            <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            智能导入
          </button>
          <button
            type="button"
            onClick={() => setShowNewDeck((v) => !v)}
            className="dt-btn-primary inline-flex items-center gap-1.5 px-3 py-2 text-xs md:text-sm"
          >
            <Plus className="w-4 h-4" />
            新建卡组
          </button>
        </div>
      </div>

      {error && (
        <div className="dt-panel p-3 text-sm" style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}>
          {error}
        </div>
      )}
      {message && (
        <div className="dt-panel p-3 text-sm font-medium" style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}>
          {message}
        </div>
      )}

      {showNewDeck && (
        <div className="dt-panel p-5 space-y-3">
          <div className="font-bold dt-heading">新建卡组</div>
          <div className="grid sm:grid-cols-3 gap-3">
            <input
              value={deckName}
              onChange={(e) => setDeckName(e.target.value)}
              placeholder="卡组名称"
              className="dt-input px-3 py-2 text-sm"
            />
            <select
              value={deckMod}
              onChange={(e) => setDeckMod(e.target.value)}
              className="dt-input px-3 py-2 text-sm"
            >
              {modules.map((m) => (
                <option key={m.moduleType} value={m.moduleType}>
                  {m.displayName}
                </option>
              ))}
            </select>
            <input
              value={deckDesc}
              onChange={(e) => setDeckDesc(e.target.value)}
              placeholder="简短描述（可选）"
              className="dt-input px-3 py-2 text-sm"
            />
          </div>
          <button type="button" onClick={handleCreateDeck} className="dt-btn-primary px-4 py-2 text-sm">
            保存卡组
          </button>
        </div>
      )}

      <div className="grid lg:grid-cols-4 gap-4 md:gap-5">
        <div className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible hide-scrollbar pb-1 lg:pb-0">
          {decks.map((d) => {
            const active = d.id === selectedDeckId
            return (
              <div
                key={d.id}
                onClick={() => setSelectedDeckId(d.id)}
                className="dt-panel p-3 cursor-pointer flex items-center justify-between gap-2 transition shrink-0 min-w-[160px] lg:min-w-0"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  borderColor: active ? 'var(--accent)' : 'var(--border-color)',
                }}
              >
                <div className="min-w-0">
                  <div className="font-bold text-sm truncate dt-heading">{d.name}</div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    {d.totalCount} 条
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    handleDeleteDeck(d.id)
                  }}
                  className="p-1 cursor-pointer opacity-70 hover:opacity-100"
                  style={{ color: 'var(--danger)' }}
                  title="删除卡组"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            )
          })}
        </div>

        <div className="lg:col-span-3 space-y-3">
          {/* Deck quick action bar */}
          {selectedDeck && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {STATE_FILTERS.map((f) => {
                  const active = stateFilter === f.id
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setStateFilter(f.id)}
                      className="px-2.5 py-1 text-xs font-bold cursor-pointer transition"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                        color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                        border: active ? '1.5px solid var(--accent)' : '1.5px solid var(--border-color)',
                        borderRadius: 'var(--radius-btn)',
                      }}
                    >
                      {f.label}
                    </button>
                  )
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {batchOptimizing ? (
                  <button
                    type="button"
                    onClick={() => {
                      batchCancelRef.current = true
                    }}
                    className="dt-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
                    style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                  >
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    优化中 {batchOptimizing.done}/{batchOptimizing.total}（取消）
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(optimizingId) || items.length === 0}
                    onClick={() => void handleBatchOptimizeDeck()}
                    className="dt-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                  >
                    <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                    批量优化本组
                  </button>
                )}
                <button
                  type="button"
                  disabled={selectedDeck.totalCount === 0}
                  onClick={() => navigate(`/review?deckId=${encodeURIComponent(selectedDeck.id)}`)}
                  className="dt-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  复习此卡组
                </button>
                <button
                  type="button"
                  disabled={busySession || selectedDeck.totalCount === 0}
                  onClick={handleStartDeckQuiz}
                  className="dt-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                >
                  <Play className="w-3.5 h-3.5" />
                  抽查此卡组
                </button>
              </div>
            </div>
          )}

          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-2.5" style={{ color: 'var(--text-secondary)' }} />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') refreshItems(selectedDeckId, keyword)
              }}
              placeholder="搜索标题或内容，按回车筛选..."
              className="dt-input w-full pl-9 pr-3 py-2 text-sm"
            />
          </div>

          <div className="dt-panel dt-divider overflow-hidden">
            {displayedItems.length === 0 ? (
              <div className="p-10 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
                当前筛选下暂无知识点
              </div>
            ) : (
              displayedItems.map((it) => {
                const isOpen = expandedId === it.id
                const isEditing = editState?.itemId === it.id
                const stKey = it.memoryState?.state ?? 'New'
                const stMeta = STATE_LABELS[stKey] ?? STATE_LABELS.New
                const { ReferenceView } = getModuleView(it.moduleType)

                return (
                  <div key={it.id}>
                    <button
                      type="button"
                      onClick={() => {
                        if (isOpen) {
                          setExpandedId(null)
                          if (isEditing) setEditState(null)
                        } else {
                          setExpandedId(it.id)
                        }
                      }}
                      className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:opacity-90 transition"
                    >
                      <span className="font-semibold text-sm truncate min-w-0 flex-1">{it.title}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className="px-2 py-0.5 text-[11px] font-bold"
                          style={{
                            backgroundColor: stMeta.bg,
                            color: stMeta.color,
                            border: '1px solid var(--border-color)',
                            borderRadius: 'var(--radius-btn)',
                          }}
                        >
                          {stMeta.label}
                        </span>
                        {isOpen ? (
                          <ChevronUp className="w-4 h-4" style={{ color: 'var(--text-secondary)' }} />
                        ) : (
                          <ChevronDown className="w-4 h-4" style={{ color: 'var(--text-secondary)' }} />
                        )}
                      </div>
                    </button>

                    {isOpen && (
                      <div
                        className="px-4 pb-4 pt-3 border-t space-y-3"
                        style={{
                          backgroundColor: 'var(--bg-surface-alt)',
                          borderColor: 'var(--border-color)',
                        }}
                      >
                        {isEditing && editState ? (
                          <div className="space-y-2.5 text-sm">
                            <input
                              value={editState.title}
                              onChange={(e) => setEditState({ ...editState, title: e.target.value })}
                              placeholder="标题"
                              className="dt-input w-full px-3 py-1.5 text-sm font-semibold"
                            />
                            {editState.moduleType === 'vocab' && (
                              <div className="grid sm:grid-cols-2 gap-2">
                                <input
                                  value={editState.fields.word}
                                  onChange={(e) => setEditField('word', e.target.value)}
                                  placeholder="单词"
                                  className="dt-input px-3 py-1.5 text-xs"
                                />
                                <input
                                  value={editState.fields.phonetic}
                                  onChange={(e) => setEditField('phonetic', e.target.value)}
                                  placeholder="音标"
                                  className="dt-input px-3 py-1.5 text-xs"
                                />
                                <input
                                  value={editState.fields.pos}
                                  onChange={(e) => setEditField('pos', e.target.value)}
                                  placeholder="词性"
                                  className="dt-input px-3 py-1.5 text-xs"
                                />
                                <input
                                  value={editState.fields.meaningZh}
                                  onChange={(e) => setEditField('meaningZh', e.target.value)}
                                  placeholder="中文释义"
                                  className="dt-input px-3 py-1.5 text-xs"
                                />
                                <input
                                  value={editState.fields.rootsAffixes}
                                  onChange={(e) => setEditField('rootsAffixes', e.target.value)}
                                  placeholder="词根词缀（可选）"
                                  className="dt-input sm:col-span-2 px-3 py-1.5 text-xs"
                                />
                                <textarea
                                  value={editState.fields.examples}
                                  onChange={(e) => setEditField('examples', e.target.value)}
                                  rows={2}
                                  placeholder="例句（每行一条）"
                                  className="dt-input sm:col-span-2 px-3 py-1.5 text-xs"
                                />
                              </div>
                            )}
                            {(editState.moduleType === 'java_qa' || editState.moduleType === 'csharp_qa') && (
                              <div className="space-y-2">
                                <input
                                  value={editState.fields.question}
                                  onChange={(e) => setEditField('question', e.target.value)}
                                  placeholder="问题"
                                  className="dt-input w-full px-3 py-1.5 text-xs"
                                />
                                <input
                                  value={editState.fields.mnemonic ?? ''}
                                  onChange={(e) => setEditField('mnemonic', e.target.value)}
                                  placeholder="记忆口诀 / 框架（可选）"
                                  className="dt-input w-full px-3 py-1.5 text-xs"
                                />
                                <textarea
                                  value={editState.fields.answerSummary}
                                  onChange={(e) => setEditField('answerSummary', e.target.value)}
                                  rows={7}
                                  placeholder="参考答案（支持 Markdown 分点与 **加粗重点**）"
                                  className="dt-input w-full px-3 py-1.5 text-xs"
                                />
                                <textarea
                                  value={editState.fields.rubricPoints}
                                  onChange={(e) => setEditField('rubricPoints', e.target.value)}
                                  rows={3}
                                  placeholder="得分要点（每行一项，格式：关键词: 描述）"
                                  className="dt-input w-full px-3 py-1.5 text-xs"
                                />
                                <textarea
                                  value={editState.fields.pitfalls}
                                  onChange={(e) => setEditField('pitfalls', e.target.value)}
                                  rows={2}
                                  placeholder="易错点（每行一项）"
                                  className="dt-input w-full px-3 py-1.5 text-xs"
                                />
                                <textarea
                                  value={editState.fields.codeSnippet}
                                  onChange={(e) => setEditField('codeSnippet', e.target.value)}
                                  rows={3}
                                  placeholder="代码示例（可选）"
                                  className="dt-input w-full px-3 py-1.5 text-xs font-mono"
                                />
                              </div>
                            )}
                            {editState.moduleType === 'algorithm' && (
                              <div className="grid sm:grid-cols-2 gap-2">
                                <input
                                  value={editState.fields.name}
                                  onChange={(e) => setEditField('name', e.target.value)}
                                  placeholder="题目名称"
                                  className="dt-input px-3 py-1.5 text-xs"
                                />
                                <input
                                  value={editState.fields.difficulty}
                                  onChange={(e) => setEditField('difficulty', e.target.value)}
                                  placeholder="难度"
                                  className="dt-input px-3 py-1.5 text-xs"
                                />
                                <input
                                  value={editState.fields.timeComplexity}
                                  onChange={(e) => setEditField('timeComplexity', e.target.value)}
                                  placeholder="时间复杂度"
                                  className="dt-input px-3 py-1.5 text-xs font-mono"
                                />
                                <input
                                  value={editState.fields.spaceComplexity}
                                  onChange={(e) => setEditField('spaceComplexity', e.target.value)}
                                  placeholder="空间复杂度"
                                  className="dt-input px-3 py-1.5 text-xs font-mono"
                                />
                                <textarea
                                  value={editState.fields.coreIdea}
                                  onChange={(e) => setEditField('coreIdea', e.target.value)}
                                  rows={3}
                                  placeholder="核心思路"
                                  className="dt-input sm:col-span-2 px-3 py-1.5 text-xs"
                                />
                                <textarea
                                  value={editState.fields.templateCode}
                                  onChange={(e) => setEditField('templateCode', e.target.value)}
                                  rows={4}
                                  placeholder="模板代码"
                                  className="dt-input sm:col-span-2 px-3 py-1.5 text-xs font-mono"
                                />
                              </div>
                            )}
                            {editState.moduleType !== 'vocab' &&
                              editState.moduleType !== 'java_qa' &&
                              editState.moduleType !== 'csharp_qa' &&
                              editState.moduleType !== 'algorithm' && (
                                <div className="space-y-2">
                                  <textarea
                                    value={editState.fields.prompt}
                                    onChange={(e) => setEditField('prompt', e.target.value)}
                                    rows={2}
                                    placeholder="题目 / 提示"
                                    className="dt-input w-full px-3 py-1.5 text-xs"
                                  />
                                  <input
                                    value={editState.fields.mnemonic ?? ''}
                                    onChange={(e) => setEditField('mnemonic', e.target.value)}
                                    placeholder="记忆口诀 / 框架（可选）"
                                    className="dt-input w-full px-3 py-1.5 text-xs"
                                  />
                                  <textarea
                                    value={editState.fields.answer}
                                    onChange={(e) => setEditField('answer', e.target.value)}
                                    rows={7}
                                    placeholder="参考答案（支持 Markdown 分点与 **加粗重点**）"
                                    className="dt-input w-full px-3 py-1.5 text-xs"
                                  />
                                  <textarea
                                    value={editState.fields.keyPoints}
                                    onChange={(e) => setEditField('keyPoints', e.target.value)}
                                    rows={2}
                                    placeholder="关键要点（每行一项）"
                                    className="dt-input w-full px-3 py-1.5 text-xs"
                                  />
                                </div>
                              )}
                            <input
                              value={editState.tagsText}
                              onChange={(e) => setEditState({ ...editState, tagsText: e.target.value })}
                              placeholder="标签（逗号分隔）"
                              className="dt-input w-full px-3 py-1.5 text-xs"
                            />
                            <div className="flex justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => setEditState(null)}
                                className="dt-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                              >
                                <X className="w-3.5 h-3.5" />
                                取消
                              </button>
                              <button
                                type="button"
                                disabled={savingEdit}
                                onClick={() => handleSaveEdit(it)}
                                className="dt-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                              >
                                <Check className="w-3.5 h-3.5" />
                                {savingEdit ? '保存中...' : '保存'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <ReferenceView payload={it.payload ?? {}} />
                            <div
                              className="pt-2.5 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
                              style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span>复习 {it.memoryState?.reps ?? 0} 次</span>
                                {(it.memoryState?.lapses ?? 0) > 0 && (
                                  <span style={{ color: 'var(--danger)' }}>
                                    遗忘 {it.memoryState?.lapses} 次
                                  </span>
                                )}
                                {it.tags.map((t) => (
                                  <span key={t} style={{ color: 'var(--accent)' }}>
                                    #{t}
                                  </span>
                                ))}
                              </div>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={Boolean(optimizingId) || Boolean(batchOptimizing)}
                                  onClick={() => void handleOptimizeItem(it)}
                                  className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-50"
                                >
                                  {optimizingId === it.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" style={{ color: 'var(--accent)' }} />
                                  ) : (
                                    <Sparkles className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                                  )}
                                  {optimizingId === it.id ? '优化中...' : 'AI 优化易背版'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditState(buildEditState(it))}
                                  className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                                >
                                  <Pencil className="w-3 h-3" />
                                  编辑
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteItem(it.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs cursor-pointer font-semibold"
                                  style={{ color: 'var(--danger)' }}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  删除
                                </button>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
