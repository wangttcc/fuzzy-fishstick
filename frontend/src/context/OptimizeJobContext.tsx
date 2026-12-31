import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { api } from '../api/client'
import { getRuntimeScopeKey, subscribeRuntimeConfig } from '../api/runtimeConfig'
import type { KnowledgeItemDto } from '../types'

export interface BatchOptimizeJob {
  deckId: string
  deckName: string
  done: number
  total: number
  succeeded: number
  failed: number
  status: 'running' | 'completed' | 'cancelled'
  message: string
  error: string
}

type ItemUpdatedListener = (updated: KnowledgeItemDto) => void

interface OptimizeJobContextValue {
  optimizingItemIds: Record<string, boolean>
  batchJob: BatchOptimizeJob | null
  startSingleOptimize: (item: KnowledgeItemDto) => Promise<KnowledgeItemDto>
  startBatchOptimize: (deckId: string, deckName: string, items: KnowledgeItemDto[]) => Promise<void>
  cancelBatchOptimize: () => void
  clearBatchNotice: () => void
  subscribeOptimizedItem: (listener: ItemUpdatedListener) => () => void
}

const OptimizeJobContext = createContext<OptimizeJobContextValue | null>(null)

export function OptimizeJobProvider({ children }: { children: ReactNode }) {
  const [optimizingItemIds, setOptimizingItemIds] = useState<Record<string, boolean>>({})
  const [batchJob, setBatchJob] = useState<BatchOptimizeJob | null>(null)

  const scopeKeyRef = useRef<string>(getRuntimeScopeKey())
  const batchCancelRef = useRef(false)
  const batchEpochRef = useRef(0)
  const batchRunningRef = useRef(false)
  const listenersRef = useRef<Set<ItemUpdatedListener>>(new Set())

  const notifyItemUpdated = useCallback((updated: KnowledgeItemDto) => {
    listenersRef.current.forEach((cb) => {
      try {
        cb(updated)
      } catch {
        // ignore listener error
      }
    })
  }, [])

  const subscribeOptimizedItem = useCallback((listener: ItemUpdatedListener) => {
    listenersRef.current.add(listener)
    return () => {
      listenersRef.current.delete(listener)
    }
  }, [])

  useEffect(() => {
    return subscribeRuntimeConfig((cfg) => {
      const nextScope = getRuntimeScopeKey(cfg)
      if (nextScope === scopeKeyRef.current) return
      scopeKeyRef.current = nextScope
      batchCancelRef.current = true
      batchEpochRef.current++
      batchRunningRef.current = false
      setOptimizingItemIds({})
      setBatchJob(null)
    })
  }, [])

  const startSingleOptimize = useCallback(
    async (item: KnowledgeItemDto): Promise<KnowledgeItemDto> => {
      const epoch = batchEpochRef.current
      setOptimizingItemIds((prev) => ({ ...prev, [item.id]: true }))
      try {
        const updated = await api.optimizeItemMemory(item.id)
        if (epoch === batchEpochRef.current) {
          notifyItemUpdated(updated)
        }
        return updated
      } finally {
        if (epoch === batchEpochRef.current) {
          setOptimizingItemIds((prev) => {
            const copy = { ...prev }
            delete copy[item.id]
            return copy
          })
        }
      }
    },
    [notifyItemUpdated]
  )

  const startBatchOptimize = useCallback(
    async (deckId: string, deckName: string, items: KnowledgeItemDto[]) => {
      if (batchRunningRef.current || items.length === 0) return

      const targets = [...items]
      const epoch = ++batchEpochRef.current
      batchCancelRef.current = false
      batchRunningRef.current = true

      setBatchJob({
        deckId,
        deckName,
        done: 0,
        total: targets.length,
        succeeded: 0,
        failed: 0,
        status: 'running',
        message: '',
        error: '',
      })

      let cursor = 0
      let succeeded = 0
      let failed = 0
      let done = 0
      let firstError = ''

      const worker = async () => {
        while (!batchCancelRef.current && epoch === batchEpochRef.current) {
          const idx = cursor++
          if (idx >= targets.length) break
          const target = targets[idx]
          try {
            const updated = await api.optimizeItemMemory(target.id)
            if (epoch !== batchEpochRef.current) break
            succeeded++
            notifyItemUpdated(updated)
          } catch (e: any) {
            if (epoch !== batchEpochRef.current) break
            failed++
            if (!firstError) firstError = e?.message ?? '未知错误'
          } finally {
            if (epoch === batchEpochRef.current) {
              done++
              setBatchJob((prev) =>
                prev && prev.status === 'running'
                  ? { ...prev, done, succeeded, failed }
                  : prev
              )
            }
          }
        }
      }

      await Promise.all([worker(), worker()])

      if (epoch !== batchEpochRef.current) return
      batchRunningRef.current = false
      const cancelled = batchCancelRef.current

      if (cancelled) {
        setBatchJob({
          deckId,
          deckName,
          done,
          total: targets.length,
          succeeded,
          failed,
          status: 'cancelled',
          message: `已取消批量优化：已完成 ${succeeded} 条${failed > 0 ? `，失败 ${failed} 条` : ''}`,
          error: '',
        })
      } else if (failed > 0) {
        setBatchJob({
          deckId,
          deckName,
          done,
          total: targets.length,
          succeeded,
          failed,
          status: 'completed',
          message: `批量优化完成：成功 ${succeeded} 条，失败 ${failed} 条`,
          error: firstError ? `部分卡片优化失败：${firstError}` : '',
        })
      } else {
        setBatchJob({
          deckId,
          deckName,
          done,
          total: targets.length,
          succeeded,
          failed,
          status: 'completed',
          message: `批量优化完成：已成功优化全部 ${succeeded} 张卡片`,
          error: '',
        })
      }
    },
    [notifyItemUpdated]
  )

  const cancelBatchOptimize = useCallback(() => {
    batchCancelRef.current = true
  }, [])

  const clearBatchNotice = useCallback(() => {
    setBatchJob((prev) => (prev?.status === 'running' ? prev : null))
  }, [])

  return (
    <OptimizeJobContext.Provider
      value={{
        optimizingItemIds,
        batchJob,
        startSingleOptimize,
        startBatchOptimize,
        cancelBatchOptimize,
        clearBatchNotice,
        subscribeOptimizedItem,
      }}
    >
      {children}
    </OptimizeJobContext.Provider>
  )
}

export function useOptimizeJob() {
  const ctx = useContext(OptimizeJobContext)
  if (!ctx) throw new Error('useOptimizeJob must be used inside OptimizeJobProvider')
  return ctx
}
