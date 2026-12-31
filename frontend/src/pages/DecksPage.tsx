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
import { useOptimizeJob } from '../context/OptimizeJobContext'
import { useStudyRuntime } from '../context/StudyRuntimeContext'
import { saveStudyReturnTarget, setActiveStudySessionId } from '../utils/studyNav'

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

interface RubricPointDraft {
  key: string
  description: string
  weight: string
}

interface EditState {
  itemId: string
  moduleType: string
  title: string
  tagsText: string
  fields: Record<string, string>
  rubricRows?: RubricPointDraft[]
}

interface DecksDraft {
  selectedDeckId: string
  keyword: string
  appliedKeyword: string
  stateFilter: StateFilter
  expandedId: string | null
  editState: EditState | null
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
    appliedKeyword: '',
    stateFilter: 'all',
    expandedId: null,
    editState: null,
    showNewDeck: false,
    deckName: '',
    deckDesc: '',
    deckMod: 'vocab',
  }
  try {
    const raw = sessionStorage.getItem(DECKS_DRAFT_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<DecksDraft>
    const stateFilter: StateFilter =
      parsed.stateFilter === 'new' || parsed.stateFilter === 'review' || parsed.stateFilter === 'weak'
        ? parsed.stateFilter
        : 'all'
    return {
      selectedDeckId: typeof parsed.selectedDeckId === 'string' ? parsed.selectedDeckId : '',
      keyword: typeof parsed.keyword === 'string' ? parsed.keyword : '',
      appliedKeyword: typeof parsed.appliedKeyword === 'string' ? parsed.appliedKeyword : '',
      stateFilter,
      expandedId: typeof parsed.expandedId === 'string' ? parsed.expandedId : null,
      editState: parsed.editState && typeof parsed.editState.itemId === 'string' ? parsed.editState : null,
      showNewDeck: Boolean(parsed.showNewDeck),
      deckName: typeof parsed.deckName === 'string' ? parsed.deckName : '',
      deckDesc: typeof parsed.deckDesc === 'string' ? parsed.deckDesc : '',
      deckMod: typeof parsed.deckMod === 'string' && parsed.deckMod ? parsed.deckMod : 'vocab',
    }
  } catch {
    return fallback
  }
}

function buildEditState(item: KnowledgeItemDto): EditState {
  const p = item.payload ?? {}
  const fields: Record<string, string> = {}
  let rubricRows: RubricPointDraft[] | undefined
  if (item.moduleType === 'vocab') {
    fields.word = p.word ?? item.title
    fields.phonetic = p.phonetic ?? ''
    fields.pos = p.pos ?? ''
    fields.meaningZh = p.meaningZh ?? ''
    fields.mnemonic = p.mnemonic ?? ''
    fields.rootsAffixes = p.rootsAffixes ?? ''
    fields.examples = Array.isArray(p.examples) ? p.examples.join('\n') : ''
    fields.synonyms = Array.isArray(p.synonyms) ? p.synonyms.join(', ') : ''
  } else if (item.moduleType === 'java_qa' || item.moduleType === 'csharp_qa') {
    fields.question = p.question ?? item.title
    fields.mnemonic = p.mnemonic ?? ''
    fields.answerSummary = p.answerSummary ?? ''
    rubricRows = Array.isArray(p.rubricPoints)
      ? p.rubricPoints.map((r: any) => ({
          key: String(r.key ?? ''),
          description: String(r.description ?? ''),
          weight: String(r.weight ?? 1),
        }))
      : []
    fields.pitfalls = Array.isArray(p.pitfalls) ? p.pitfalls.join('\n') : ''
    fields.followUps = Array.isArray(p.followUps) ? p.followUps.join('\n') : ''
    fields.codeSnippet = p.codeSnippet ?? ''
  } else if (item.moduleType === 'algorithm') {
    fields.name = p.name ?? item.title
    fields.difficulty = p.difficulty ?? ''
    fields.pattern = p.pattern ?? ''
    fields.language = p.language ?? ''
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
    rubricRows,
  }
}

function buildUpdatedPayload(original: Record<string, any>, edit: EditState): Record<string, any> {
  const f = edit.fields
  const splitLines = (s: string) =>
    (s ?? '')
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean)
  const splitComma = (s: string) =>
    (s ?? '')
      .split(/[,，]/)
      .map((x) => x.trim())
      .filter(Boolean)

  if (edit.moduleType === 'vocab') {
    return {
      ...original,
      word: (f.word ?? '').trim(),
      phonetic: (f.phonetic ?? '').trim(),
      pos: (f.pos ?? '').trim(),
      meaningZh: (f.meaningZh ?? '').trim(),
      mnemonic: (f.mnemonic ?? '').trim(),
      rootsAffixes: (f.rootsAffixes ?? '').trim(),
      examples: splitLines(f.examples),
      synonyms: splitComma(f.synonyms),
    }
  }
  if (edit.moduleType === 'java_qa' || edit.moduleType === 'csharp_qa') {
    const rubricPoints = (edit.rubricRows ?? [])
      .filter((r) => r.key.trim() || r.description.trim())
      .map((r) => ({
        key: r.key.trim(),
        description: r.description.trim(),
        weight: Number.isFinite(Number(r.weight)) && Number(r.weight) > 0 ? Number(r.weight) : 1,
      }))
    return {
      ...original,
      question: (f.question ?? '').trim(),
      mnemonic: (f.mnemonic ?? '').trim(),
      answerSummary: (f.answerSummary ?? '').trim(),
      rubricPoints,
      pitfalls: splitLines(f.pitfalls),
      followUps: splitLines(f.followUps),
      codeSnippet: f.codeSnippet ?? '',
    }
  }
  if (edit.moduleType === 'algorithm') {
    return {
      ...original,
      name: (f.name ?? '').trim(),
      difficulty: (f.difficulty ?? '').trim(),
      pattern: (f.pattern ?? '').trim(),
      language: (f.language ?? '').trim(),
      timeComplexity: (f.timeComplexity ?? '').trim(),
      spaceComplexity: (f.spaceComplexity ?? '').trim(),
      coreIdea: (f.coreIdea ?? '').trim(),
      edgeCases: splitLines(f.edgeCases),
      templateCode: f.templateCode ?? '',
    }
  }
  return {
    ...original,
    prompt: (f.prompt ?? '').trim(),
    mnemonic: (f.mnemonic ?? '').trim(),
    answer: (f.answer ?? '').trim(),
    keyPoints: splitLines(f.keyPoints),
    notes: (f.notes ?? '').trim(),
  }
}

export function DecksPage() {
  const navigate = useNavigate()
  const initialDraftRef = useRef<DecksDraft | null>(null)
  if (!initialDraftRef.current) {
    initialDraftRef.current = readDecksDraft()
  }

  const {
    optimizingItemIds,
    batchJob,
    startSingleOptimize,
    startBatchOptimize,
    cancelBatchOptimize,
    subscribeOptimizedItem,
  } = useOptimizeJob()
  const { activeSession, refreshActiveSession } = useStudyRuntime()

  const [decks, setDecks] = useState<DeckSummary[]>([])
  const [modules, setModules] = useState<LearningModuleMeta[]>([])
  const [selectedDeckId, setSelectedDeckId] = useState<string>(initialDraftRef.current.selectedDeckId)
  const [items, setItems] = useState<KnowledgeItemDto[]>([])
  const [keyword, setKeyword] = useState(initialDraftRef.current.keyword)
  const [appliedKeyword, setAppliedKeyword] = useState(initialDraftRef.current.appliedKeyword)
  const [stateFilter, setStateFilter] = useState<StateFilter>(initialDraftRef.current.stateFilter)
  const [expandedId, setExpandedId] = useState<string | null>(initialDraftRef.current.expandedId)
  const [editState, setEditState] = useState<EditState | null>(initialDraftRef.current.editState)
  const [savingEdit, setSavingEdit] = useState(false)
  const [busySession, setBusySession] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const prevSelectedDeckRef = useRef<string>(initialDraftRef.current.selectedDeckId)

  // New deck form
  const [showNewDeck, setShowNewDeck] = useState(initialDraftRef.current.showNewDeck)
  const [deckName, setDeckName] = useState(initialDraftRef.current.deckName)
  const [deckDesc, setDeckDesc] = useState(initialDraftRef.current.deckDesc)
  const [deckMod, setDeckMod] = useState(initialDraftRef.current.deckMod)
  const [deckDailyLimit, setDeckDailyLimit] = useState('20')
  const [deckRetention, setDeckRetention] = useState('0.90')

  // Selected deck settings form
  const [showDeckSettings, setShowDeckSettings] = useState(false)
  const [editDeckName, setEditDeckName] = useState('')
  const [editDeckDesc, setEditDeckDesc] = useState('')
  const [editDeckDailyLimit, setEditDeckDailyLimit] = useState('20')
  const [editDeckRetention, setEditDeckRetention] = useState('0.90')
  const [savingDeckSettings, setSavingDeckSettings] = useState(false)

  useEffect(() => {
    return subscribeOptimizedItem((updated) => {
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)))
    })
  }, [subscribeOptimizedItem])

  useEffect(() => {
    try {
      const draft: DecksDraft = {
        selectedDeckId,
        keyword,
        appliedKeyword,
        stateFilter,
        expandedId,
        editState,
        showNewDeck,
        deckName,
        deckDesc,
        deckMod,
      }
      sessionStorage.setItem(DECKS_DRAFT_KEY, JSON.stringify(draft))
    } catch {
      // ignore
    }
  }, [selectedDeckId, keyword, appliedKeyword, stateFilter, expandedId, editState, showNewDeck, deckName, deckDesc, deckMod])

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

  async function refreshItems(deckId: string, kw = appliedKeyword) {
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
    const deckChanged = prevSelectedDeckRef.current !== selectedDeckId && prevSelectedDeckRef.current !== ''
    prevSelectedDeckRef.current = selectedDeckId
    if (deckChanged) {
      setExpandedId(null)
      setEditState(null)
      setShowDeckSettings(false)
      setKeyword('')
      setAppliedKeyword('')
    }
    if (!selectedDeckId) {
      setItems([])
      return
    }
    refreshItems(selectedDeckId, deckChanged ? '' : appliedKeyword).catch((e) => setError(e.message))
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
    const limit = Number(deckDailyLimit.trim())
    const retention = Number(deckRetention.trim())
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      setError('每日新卡上限必须是 1~200 之间的整数')
      return
    }
    if (!Number.isFinite(retention) || retention < 0.7 || retention > 0.99) {
      setError('目标记忆留存率必须在 0.7~0.99 之间')
      return
    }
    try {
      setError('')
      const created = await api.createDeck({
        name: deckName.trim(),
        description: deckDesc.trim(),
        moduleType: deckMod,
        dailyNewLimit: limit,
        targetRetention: retention,
      })
      setDeckName('')
      setDeckDesc('')
      setDeckDailyLimit('20')
      setDeckRetention('0.90')
      setShowNewDeck(false)
      await refreshDecks(created.id)
      setMessage('卡组已创建')
    } catch (e: any) {
      setError(e.message)
    }
  }

  function handleOpenDeckSettings(deck: DeckSummary) {
    if (showDeckSettings) {
      setShowDeckSettings(false)
      return
    }
    setEditDeckName(deck.name)
    setEditDeckDesc(deck.description)
    setEditDeckDailyLimit(String(deck.dailyNewLimit))
    setEditDeckRetention(String(deck.targetRetention))
    setShowDeckSettings(true)
  }

  async function handleSaveDeckSettings() {
    if (!selectedDeck || savingDeckSettings) return
    const limit = Number(editDeckDailyLimit.trim())
    const retention = Number(editDeckRetention.trim())
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      setError('每日新卡上限必须是 1~200 之间的整数')
      return
    }
    if (!Number.isFinite(retention) || retention < 0.7 || retention > 0.99) {
      setError('目标记忆留存率必须在 0.7~0.99 之间')
      return
    }
    try {
      setSavingDeckSettings(true)
      setError('')
      await api.updateDeck(selectedDeck.id, {
        name: editDeckName.trim() || selectedDeck.name,
        description: editDeckDesc.trim(),
        dailyNewLimit: limit,
        targetRetention: retention,
      })
      setShowDeckSettings(false)
      await refreshDecks(selectedDeck.id)
      setMessage('卡组计划设置已保存')
    } catch (e: any) {
      setError(e?.message ?? '保存卡组设置失败')
    } finally {
      setSavingDeckSettings(false)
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
    if (!confirm('确定删除该知识点吗？此操作无法撤销。')) return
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
    if (activeSession && activeSession.mode === 'Daily' && activeSession.deckId === selectedDeckId) {
      const returnState = { returnTo: '/decks', returnLabel: '返回知识题库' }
      saveStudyReturnTarget(activeSession.id, returnState)
      setActiveStudySessionId(activeSession.id)
      navigate(`/study/${activeSession.id}`, { state: returnState })
      return
    }
    try {
      setBusySession(true)
      setError('')
      const res = await api.createSession({ mode: 'Daily', deckId: selectedDeckId })
      const returnState = { returnTo: '/decks', returnLabel: '返回知识题库' }
      saveStudyReturnTarget(res.id, returnState)
      setActiveStudySessionId(res.id)
      void refreshActiveSession()
      navigate(`/study/${res.id}`, { state: returnState })
    } catch (e: any) {
      setError(e.message ?? '创建抽查会话失败')
    } finally {
      setBusySession(false)
    }
  }

  async function handleOptimizeItem(item: KnowledgeItemDto) {
    if (optimizingItemIds[item.id] || batchJob?.status === 'running') return
    try {
      setError('')
      setMessage('')
      await startSingleOptimize(item)
      setMessage(`已将「${item.title}」优化为易背诵结构`)
    } catch (e: any) {
      setError(e?.message ?? 'AI 优化失败')
    }
  }

  async function handleBatchOptimizeDeck() {
    if (batchJob?.status === 'running' || !selectedDeck || items.length === 0) return
    const ok = confirm(`确定要调用 DeepSeek 将当前卡组的 ${items.length} 张卡片全部优化为易背版（含记忆口诀与分层要点）吗？预计需要数十秒。`)
    if (!ok) return
    setError('')
    setMessage('')
    await startBatchOptimize(selectedDeck.id, selectedDeck.name, items)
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
          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span style={{ color: 'var(--text-secondary)' }}>每日新卡上限 (1~200)</span>
              <input
                type="number"
                min={1}
                max={200}
                value={deckDailyLimit}
                onChange={(e) => setDeckDailyLimit(e.target.value)}
                className="dt-input w-full px-3 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span style={{ color: 'var(--text-secondary)' }}>目标记忆留存率 (0.7~0.99)</span>
              <input
                type="number"
                step={0.01}
                min={0.7}
                max={0.99}
                value={deckRetention}
                onChange={(e) => setDeckRetention(e.target.value)}
                className="dt-input w-full px-3 py-1.5"
              />
            </label>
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

        <div className="lg:col-span-3 min-w-0 space-y-3">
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
                {batchJob?.status === 'running' ? (
                  <button
                    type="button"
                    onClick={cancelBatchOptimize}
                    className="dt-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold"
                    style={{ borderColor: 'var(--accent)', color: 'var(--accent)' }}
                  >
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {batchJob.deckName} 优化中 {batchJob.done}/{batchJob.total}（取消）
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={items.length === 0}
                    onClick={() => void handleBatchOptimizeDeck()}
                    className="dt-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                  >
                    <Sparkles className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                    批量优化本组
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleOpenDeckSettings(selectedDeck)}
                  className="dt-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                >
                  <Settings className="w-3.5 h-3.5" />
                  卡组计划设置
                </button>
                <button
                  type="button"
                  disabled={selectedDeck.totalCount === 0}
                  onClick={() =>
                    navigate(`/review?deckId=${encodeURIComponent(selectedDeck.id)}`, {
                      state: { returnTo: '/decks', returnLabel: '返回知识题库' },
                    })
                  }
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

          {selectedDeck && (
            <div className="text-[11px] flex flex-wrap items-center gap-2 px-1" style={{ color: 'var(--text-secondary)' }}>
              <span>
                当前卡组配额：<b style={{ color: 'var(--text-primary)' }}>新卡上限 {selectedDeck.dailyNewLimit}/日</b> · 留存率{' '}
                <b style={{ color: 'var(--text-primary)' }}>{selectedDeck.targetRetention.toFixed(2)}</b>
              </span>
            </div>
          )}

          {selectedDeck && showDeckSettings && (
            <div className="dt-panel p-4 space-y-3 text-xs">
              <div className="font-bold text-sm dt-heading flex items-center justify-between">
                <span>卡组计划设置 · {selectedDeck.name}</span>
                <button
                  type="button"
                  onClick={() => setShowDeckSettings(false)}
                  className="cursor-pointer opacity-75 hover:opacity-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span style={{ color: 'var(--text-secondary)' }}>卡组名称</span>
                  <input
                    type="text"
                    value={editDeckName}
                    onChange={(e) => setEditDeckName(e.target.value)}
                    className="dt-input w-full px-3 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span style={{ color: 'var(--text-secondary)' }}>描述</span>
                  <input
                    type="text"
                    value={editDeckDesc}
                    onChange={(e) => setEditDeckDesc(e.target.value)}
                    className="dt-input w-full px-3 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span style={{ color: 'var(--text-secondary)' }}>每日新卡上限 (1~200)</span>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={editDeckDailyLimit}
                    onChange={(e) => setEditDeckDailyLimit(e.target.value)}
                    className="dt-input w-full px-3 py-1.5"
                  />
                </label>
                <label className="space-y-1">
                  <span style={{ color: 'var(--text-secondary)' }}>FSRS 目标记忆留存率 (0.7~0.99)</span>
                  <input
                    type="number"
                    step={0.01}
                    min={0.7}
                    max={0.99}
                    value={editDeckRetention}
                    onChange={(e) => setEditDeckRetention(e.target.value)}
                    className="dt-input w-full px-3 py-1.5"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDeckSettings(false)}
                  className="dt-btn-secondary px-3 py-1.5 text-xs"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={savingDeckSettings}
                  onClick={() => void handleSaveDeckSettings()}
                  className="dt-btn-primary px-3 py-1.5 text-xs"
                >
                  {savingDeckSettings ? '保存中...' : '保存卡组设置'}
                </button>
              </div>
            </div>
          )}

          {batchJob && batchJob.status !== 'running' && batchJob.message && (
            <div className="dt-panel p-2.5 text-xs font-semibold" style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}>
              {batchJob.message}
              {batchJob.error ? `（${batchJob.error}）` : ''}
            </div>
          )}

          <div className="relative flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 absolute left-3 top-2.5" style={{ color: 'var(--text-secondary)' }} />
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Enter') {
                    setAppliedKeyword(keyword)
                    void refreshItems(selectedDeckId, keyword)
                  }
                }}
                placeholder="搜索标题或正文，按回车筛选..."
                className="dt-input w-full pl-9 pr-8 py-2 text-sm"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => {
                    setKeyword('')
                    setAppliedKeyword('')
                    void refreshItems(selectedDeckId, '')
                  }}
                  className="p-1 absolute right-2 top-2 cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                  aria-label="清除搜索"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setAppliedKeyword(keyword)
                void refreshItems(selectedDeckId, keyword)
              }}
              className="dt-btn-secondary px-3 py-2 text-xs shrink-0"
            >
              搜索
            </button>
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
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between">
                                    <span className="text-[11px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                                      得分要点（结构化编辑，保留权重与冒号）
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditState({
                                          ...editState,
                                          rubricRows: [
                                            ...(editState.rubricRows ?? []),
                                            { key: '', description: '', weight: '1' },
                                          ],
                                        })
                                      }
                                      className="text-[11px] font-bold cursor-pointer"
                                      style={{ color: 'var(--accent)' }}
                                    >
                                      + 添加要点
                                    </button>
                                  </div>
                                  {(editState.rubricRows ?? []).map((row, ri) => (
                                    <div key={ri} className="grid grid-cols-12 gap-1.5 items-center">
                                      <input
                                        value={row.key}
                                        onChange={(e) => {
                                          const rows = [...(editState.rubricRows ?? [])]
                                          rows[ri] = { ...rows[ri], key: e.target.value }
                                          setEditState({ ...editState, rubricRows: rows })
                                        }}
                                        placeholder="要点词"
                                        className="dt-input col-span-3 px-2 py-1 text-xs"
                                      />
                                      <input
                                        value={row.description}
                                        onChange={(e) => {
                                          const rows = [...(editState.rubricRows ?? [])]
                                          rows[ri] = { ...rows[ri], description: e.target.value }
                                          setEditState({ ...editState, rubricRows: rows })
                                        }}
                                        placeholder="描述"
                                        className="dt-input col-span-6 px-2 py-1 text-xs"
                                      />
                                      <input
                                        type="number"
                                        min="0.1"
                                        step="0.5"
                                        value={row.weight}
                                        onChange={(e) => {
                                          const rows = [...(editState.rubricRows ?? [])]
                                          rows[ri] = { ...rows[ri], weight: e.target.value }
                                          setEditState({ ...editState, rubricRows: rows })
                                        }}
                                        placeholder="权重"
                                        className="dt-input col-span-2 px-2 py-1 text-xs font-mono"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const rows = (editState.rubricRows ?? []).filter((_, idx) => idx !== ri)
                                          setEditState({ ...editState, rubricRows: rows })
                                        }}
                                        className="col-span-1 p-1 cursor-pointer text-center"
                                        style={{ color: 'var(--danger)' }}
                                        aria-label="删除要点"
                                      >
                                        <X className="w-3.5 h-3.5 inline" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                                <textarea
                                  value={editState.fields.pitfalls}
                                  onChange={(e) => setEditField('pitfalls', e.target.value)}
                                  rows={2}
                                  placeholder="易错点（每行一项）"
                                  className="dt-input w-full px-3 py-1.5 text-xs"
                                />
                                <textarea
                                  value={editState.fields.followUps ?? ''}
                                  onChange={(e) => setEditField('followUps', e.target.value)}
                                  rows={2}
                                  placeholder="常见追问（每行一项）"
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
                                  value={editState.fields.pattern ?? ''}
                                  onChange={(e) => setEditField('pattern', e.target.value)}
                                  placeholder="算法套路 / 题型（如 双指针/二分）"
                                  className="dt-input px-3 py-1.5 text-xs"
                                />
                                <input
                                  value={editState.fields.language ?? ''}
                                  onChange={(e) => setEditField('language', e.target.value)}
                                  placeholder="语言（如 Java / C# / Python）"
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
                                  value={editState.fields.edgeCases ?? ''}
                                  onChange={(e) => setEditField('edgeCases', e.target.value)}
                                  rows={2}
                                  placeholder="边界条件（每行一项）"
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
                                  <textarea
                                    value={editState.fields.notes ?? ''}
                                    onChange={(e) => setEditField('notes', e.target.value)}
                                    rows={2}
                                    placeholder="补充备注（可选）"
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
                                  disabled={Boolean(optimizingItemIds[it.id]) || batchJob?.status === 'running'}
                                  onClick={() => void handleOptimizeItem(it)}
                                  className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-50"
                                >
                                  {optimizingItemIds[it.id] ? (
                                    <Loader2 className="w-3 h-3 animate-spin" style={{ color: 'var(--accent)' }} />
                                  ) : (
                                    <Sparkles className="w-3 h-3" style={{ color: 'var(--accent)' }} />
                                  )}
                                  {optimizingItemIds[it.id] ? '优化中...' : 'AI 优化易背版'}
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
