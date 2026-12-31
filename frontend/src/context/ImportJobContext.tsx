import { createContext, useCallback, useContext, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { api } from '../api/client'
import { getRuntimeScopeKey, subscribeRuntimeConfig } from '../api/runtimeConfig'
import type { DeckSummary, ImportCommitResponse, ImportJobState, ImportPreviewCard } from '../types'
import { useCompanion } from './CompanionContext'

export type ImportInputSource = 'file' | 'paste'
export type ImportEngineChoice = 'deepseek-chat' | 'deepseek-reasoner'

interface ImportDraftState {
  inputSource: ImportInputSource
  pasteContent: string
  mode: 'auto' | 'target'
  targetDeckId: string
  useAiSplit: boolean
  autoCreateDecks: boolean
  engineChoice: ImportEngineChoice
}

const IMPORT_DRAFT_KEY = 'dteacher_import_draft'
const VALID_ENGINES: readonly ImportEngineChoice[] = ['deepseek-chat', 'deepseek-reasoner']

function readImportDraft(): ImportDraftState {
  const fallback: ImportDraftState = {
    inputSource: 'file',
    pasteContent: '',
    mode: 'auto',
    targetDeckId: '',
    useAiSplit: true,
    autoCreateDecks: true,
    engineChoice: 'deepseek-chat',
  }
  try {
    const raw = sessionStorage.getItem(IMPORT_DRAFT_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<ImportDraftState>
    return {
      inputSource: parsed.inputSource === 'paste' ? 'paste' : 'file',
      pasteContent: typeof parsed.pasteContent === 'string' ? parsed.pasteContent : '',
      mode: parsed.mode === 'target' ? 'target' : 'auto',
      targetDeckId: typeof parsed.targetDeckId === 'string' ? parsed.targetDeckId : '',
      useAiSplit: typeof parsed.useAiSplit === 'boolean' ? parsed.useAiSplit : true,
      autoCreateDecks: typeof parsed.autoCreateDecks === 'boolean' ? parsed.autoCreateDecks : true,
      engineChoice:
        parsed.engineChoice && VALID_ENGINES.includes(parsed.engineChoice)
          ? parsed.engineChoice
          : 'deepseek-chat',
    }
  } catch {
    return fallback
  }
}

export interface EditableImportCard extends ImportPreviewCard {
  _key: string
  selected: boolean
  targetDeckValue: string
  expanded: boolean
}

interface ImportJobContextValue {
  activeJob: ImportJobState | null
  cards: EditableImportCard[]
  commitResult: ImportCommitResponse | null
  firstTargetDeckId: string | null
  committing: boolean
  error: string
  // Preserved draft inputs
  inputSource: ImportInputSource
  setInputSource: Dispatch<SetStateAction<ImportInputSource>>
  selectedFile: File | null
  setSelectedFile: Dispatch<SetStateAction<File | null>>
  pasteContent: string
  setPasteContent: Dispatch<SetStateAction<string>>
  mode: 'auto' | 'target'
  setMode: Dispatch<SetStateAction<'auto' | 'target'>>
  targetDeckId: string
  setTargetDeckId: Dispatch<SetStateAction<string>>
  useAiSplit: boolean
  setUseAiSplit: Dispatch<SetStateAction<boolean>>
  autoCreateDecks: boolean
  setAutoCreateDecks: Dispatch<SetStateAction<boolean>>
  engineChoice: ImportEngineChoice
  setEngineChoice: Dispatch<SetStateAction<ImportEngineChoice>>
  clearDraftInputs: () => void
  startFileJob: (params: {
    file: File
    useAiSplit: boolean
    autoDetectModule: boolean
    deckId?: string | null
    provider?: string
    model?: string
    decks: DeckSummary[]
  }) => Promise<void>
  startTextJob: (params: {
    content: string
    format?: string
    useAiSplit: boolean
    autoDetectModule: boolean
    deckId?: string | null
    provider?: string
    model?: string
    decks: DeckSummary[]
  }) => Promise<void>
  cancelActiveJob: () => Promise<void>
  clearJob: () => void
  updateCard: (key: string, patch: Partial<EditableImportCard>) => void
  removeCard: (key: string) => void
  toggleAll: (selected: boolean) => void
  commitSelected: (params: { defaultDeckId?: string | null; autoCreateDecks: boolean }) => Promise<ImportCommitResponse | null>
  setError: (msg: string) => void
}

const ImportJobContext = createContext<ImportJobContextValue | null>(null)

function buildDeckValue(it: ImportPreviewCard, decks: DeckSummary[]): string {
  if (it.suggestedDeckId) return it.suggestedDeckId
  if (it.suggestedDeckName) return `__auto__::${it.suggestedDeckName}`
  if (decks.length > 0) {
    const match = decks.find((d) => d.moduleType === it.moduleType) ?? decks[0]
    return match.id
  }
  return ''
}

export function ImportJobProvider({ children }: { children: ReactNode }) {
  const { triggerCorrect, triggerNotice, triggerWrong } = useCompanion()
  const [activeJob, setActiveJob] = useState<ImportJobState | null>(null)
  const [cards, setCards] = useState<EditableImportCard[]>([])
  const [commitResult, setCommitResult] = useState<ImportCommitResponse | null>(null)
  const [firstTargetDeckId, setFirstTargetDeckId] = useState<string | null>(null)
  const [committing, setCommitting] = useState(false)
  const [error, setError] = useState('')
  const scopeKeyRef = useRef<string>(getRuntimeScopeKey())
  const commitLockRef = useRef(false)
  const pollFailCountRef = useRef(0)

  const initialDraftRef = useRef<ImportDraftState | null>(null)
  if (!initialDraftRef.current) {
    initialDraftRef.current = readImportDraft()
  }
  const [inputSource, setInputSource] = useState<ImportInputSource>(initialDraftRef.current.inputSource)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [pasteContent, setPasteContent] = useState(initialDraftRef.current.pasteContent)
  const [mode, setMode] = useState<'auto' | 'target'>(initialDraftRef.current.mode)
  const [targetDeckId, setTargetDeckId] = useState(initialDraftRef.current.targetDeckId)
  const [useAiSplit, setUseAiSplit] = useState(initialDraftRef.current.useAiSplit)
  const [autoCreateDecks, setAutoCreateDecks] = useState(initialDraftRef.current.autoCreateDecks)
  const [engineChoice, setEngineChoice] = useState<ImportEngineChoice>(initialDraftRef.current.engineChoice)

  const decksSnapshotRef = useRef<DeckSummary[]>([])
  const syncedKeysRef = useRef<Set<string>>(new Set())
  const notifiedJobRef = useRef<string | null>(null)

  useEffect(() => {
    try {
      const draft: ImportDraftState = {
        inputSource,
        pasteContent,
        mode,
        targetDeckId,
        useAiSplit,
        autoCreateDecks,
        engineChoice,
      }
      sessionStorage.setItem(IMPORT_DRAFT_KEY, JSON.stringify(draft))
    } catch {
      // ignore
    }
  }, [inputSource, pasteContent, mode, targetDeckId, useAiSplit, autoCreateDecks, engineChoice])

  const clearDraftInputs = useCallback(() => {
    setSelectedFile(null)
    setPasteContent('')
  }, [])

  const mergeIncomingItems = useCallback((items: ImportPreviewCard[]) => {
    setCards((prev) => {
      const additions: EditableImportCard[] = []
      items.forEach((it, idx) => {
        const dedupKey = `${idx}:${it.title}`
        if (!syncedKeysRef.current.has(dedupKey)) {
          syncedKeysRef.current.add(dedupKey)
          additions.push({
            ...it,
            _key: dedupKey,
            selected: true,
            targetDeckValue: buildDeckValue(it, decksSnapshotRef.current),
            expanded: false,
          })
        }
      })
      return additions.length > 0 ? [...prev, ...additions] : prev
    })
  }, [])

  // Reset state when switching runtime mode/serverUrl
  useEffect(() => {
    return subscribeRuntimeConfig((cfg) => {
      const nextScope = getRuntimeScopeKey(cfg)
      if (nextScope === scopeKeyRef.current) return
      scopeKeyRef.current = nextScope
      pollFailCountRef.current = 0
      commitLockRef.current = false
      syncedKeysRef.current.clear()
      notifiedJobRef.current = null
      setActiveJob(null)
      setCards([])
      setCommitResult(null)
      setFirstTargetDeckId(null)
      setCommitting(false)
      setTargetDeckId('')
      setSelectedFile(null)
      setPasteContent('')
      setError('')
    })
  }, [])

  // Background polling detached from any specific page component (non-overlapping recursive timeout)
  const activeJobId = activeJob?.jobId
  const activeJobStatus = activeJob?.status
  useEffect(() => {
    if (!activeJobId || activeJobStatus !== 'running') return
    let disposed = false
    let timer: number | null = null
    pollFailCountRef.current = 0

    const pollOnce = async () => {
      if (disposed) return
      try {
        const detail = await api.getImportJob(activeJobId)
        if (disposed) return
        pollFailCountRef.current = 0
        setActiveJob(detail)
        if (detail.items && detail.items.length > 0) {
          mergeIncomingItems(detail.items)
        }

        if (detail.status === 'completed' && notifiedJobRef.current !== detail.jobId) {
          notifiedJobRef.current = detail.jobId
          const count = detail.itemCount ?? detail.items?.length ?? 0
          if (count > 0) {
            triggerCorrect(`文档解析完成！提取了 ${count} 条知识点，点左侧「智能导入」一键入库吧！`)
          } else {
            triggerWrong('文档里暂时没识别出知识点，换个格式或补充标题试试~')
          }
          return
        }
        if (detail.status === 'failed' && notifiedJobRef.current !== detail.jobId) {
          notifiedJobRef.current = detail.jobId
          triggerWrong(detail.error ?? '文档后台解析失败')
          return
        }
        if (detail.status !== 'running') {
          return
        }
      } catch (e: any) {
        if (disposed) return
        const msg = String(e?.message ?? '')
        const isNotFound = msg.includes('404') || msg.includes('不存在') || msg.includes('过期')
        pollFailCountRef.current++
        if (isNotFound || pollFailCountRef.current >= 3) {
          const errText = isNotFound ? '解析任务已失效或服务已切换，请重新发起解析。' : `无法获取解析进度：${msg || '网络异常'}`
          setActiveJob((prev) => (prev ? { ...prev, status: 'failed', error: errText } : prev))
          setError(errText)
          triggerWrong(errText)
          return
        }
      }
      if (!disposed) {
        timer = window.setTimeout(() => void pollOnce(), 1000)
      }
    }

    timer = window.setTimeout(() => void pollOnce(), 1000)
    return () => {
      disposed = true
      if (timer !== null) window.clearTimeout(timer)
    }
  }, [activeJobId, activeJobStatus, mergeIncomingItems, triggerCorrect, triggerWrong])

  const resetForNewJob = (decks: DeckSummary[]) => {
    decksSnapshotRef.current = decks
    syncedKeysRef.current.clear()
    notifiedJobRef.current = null
    setCards([])
    setCommitResult(null)
    setError('')
  }

  const startFileJob: ImportJobContextValue['startFileJob'] = async ({
    file,
    useAiSplit,
    autoDetectModule,
    deckId,
    provider,
    model,
    decks,
  }) => {
    resetForNewJob(decks)
    const form = new FormData()
    form.append('file', file)
    form.append('useAiSplit', String(useAiSplit))
    form.append('autoDetectModule', String(autoDetectModule))
    if (deckId) form.append('deckId', deckId)
    if (provider && provider !== 'auto') form.append('provider', provider)
    if (model) form.append('model', model)

    const job = await api.startUploadImportJob(form)
    setActiveJob(job)
    triggerNotice('thinking', `已转入后台并发解析「${file.name}」，你可以先去刷题，好了叫你~`)
  }

  const startTextJob: ImportJobContextValue['startTextJob'] = async ({
    content,
    format = 'markdown',
    useAiSplit,
    autoDetectModule,
    deckId,
    provider,
    model,
    decks,
  }) => {
    resetForNewJob(decks)
    const job = await api.startTextImportJob({
      deckId: deckId ?? null,
      format,
      content,
      useAiSplit,
      autoDetectModule,
      provider: provider && provider !== 'auto' ? provider : null,
      model: model ?? null,
    })
    setActiveJob(job)
    triggerNotice('thinking', '笔记已转入后台并发解析，你可以安心刷题，解析好我喊你~')
  }

  const cancelActiveJob = async () => {
    if (!activeJob) return
    try {
      await api.cancelImportJob(activeJob.jobId)
    } catch {
      // ignore backend error so UI is never deadlocked
    } finally {
      setActiveJob((prev) => (prev ? { ...prev, status: 'cancelled' } : prev))
      triggerNotice('idle', '已取消后台文档解析任务。')
    }
  }

  const clearJob = () => {
    setActiveJob(null)
    setCards([])
    syncedKeysRef.current.clear()
    setError('')
  }

  const updateCard = (key: string, patch: Partial<EditableImportCard>) => {
    setCards((prev) => prev.map((c) => (c._key === key ? { ...c, ...patch } : c)))
  }

  const removeCard = (key: string) => {
    setCards((prev) => prev.filter((c) => c._key !== key))
  }

  const toggleAll = (selected: boolean) => {
    setCards((prev) => prev.map((c) => ({ ...c, selected })))
  }

  const commitSelected: ImportJobContextValue['commitSelected'] = async ({ defaultDeckId, autoCreateDecks }) => {
    if (commitLockRef.current) return null
    const selected = cards.filter((c) => c.selected)
    if (selected.length === 0) {
      setError('请至少勾选 1 条要加入题库的知识点。')
      return null
    }
    commitLockRef.current = true
    setCommitting(true)
    setError('')
    try {
      const payloadItems = selected.map((c) => {
        const isAutoNew = c.targetDeckValue.startsWith('__auto__::')
        return {
          title: c.title.trim() || '未命名知识点',
          moduleType: c.moduleType,
          deckId: isAutoNew ? null : c.targetDeckValue || null,
          suggestedDeckName: isAutoNew ? c.targetDeckValue.slice('__auto__::'.length) : c.suggestedDeckName,
          tags: c.tags,
          payload: c.payload,
          difficultyHint: c.difficultyHint,
        }
      })

      const res = await api.commitImport({
        defaultDeckId: defaultDeckId ?? null,
        autoCreateDecks,
        items: payloadItems,
      })

      setCommitResult(res)
      const firstExisting = payloadItems.find((x) => x.deckId)?.deckId
      setFirstTargetDeckId(res.createdDecks[0]?.id ?? firstExisting ?? defaultDeckId ?? null)
      setCards([])
      setActiveJob(null)
      syncedKeysRef.current.clear()
      clearDraftInputs()
      triggerCorrect(`已成功转化入库 ${res.imported} 条新题！`)
      return res
    } finally {
      commitLockRef.current = false
      setCommitting(false)
    }
  }

  return (
    <ImportJobContext.Provider
      value={{
        activeJob,
        cards,
        commitResult,
        firstTargetDeckId,
        committing,
        error,
        inputSource,
        setInputSource,
        selectedFile,
        setSelectedFile,
        pasteContent,
        setPasteContent,
        mode,
        setMode,
        targetDeckId,
        setTargetDeckId,
        useAiSplit,
        setUseAiSplit,
        autoCreateDecks,
        setAutoCreateDecks,
        engineChoice,
        setEngineChoice,
        clearDraftInputs,
        startFileJob,
        startTextJob,
        cancelActiveJob,
        clearJob,
        updateCard,
        removeCard,
        toggleAll,
        commitSelected,
        setError,
      }}
    >
      {children}
    </ImportJobContext.Provider>
  )
}

export function useImportJob() {
  const ctx = useContext(ImportJobContext)
  if (!ctx) throw new Error('useImportJob must be used inside ImportJobProvider')
  return ctx
}
