import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, Play, CheckCircle2, BookOpen, ChevronDown, ChevronUp } from 'lucide-react'
import { api } from '../api/client'
import { getRuntimeScopeKey } from '../api/runtimeConfig'
import type { MistakeItem } from '../types'
import { getModuleView } from '../modules/registry'
import { saveStudyReturnTarget, setActiveStudySessionId } from '../utils/studyNav'

interface MistakesState {
  activeTag: string
  expandedId: string | null
}

function getMistakesStorageKey(): string {
  return `dteacher_mistakes_state:${getRuntimeScopeKey()}`
}

function readMistakesState(): MistakesState {
  try {
    const raw = sessionStorage.getItem(getMistakesStorageKey())
    if (!raw) return { activeTag: '', expandedId: null }
    const parsed = JSON.parse(raw) as Partial<MistakesState>
    return {
      activeTag: typeof parsed.activeTag === 'string' ? parsed.activeTag : '',
      expandedId: typeof parsed.expandedId === 'string' ? parsed.expandedId : null,
    }
  } catch {
    return { activeTag: '', expandedId: null }
  }
}

export function MistakesPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const urlTag = searchParams.get('tag')?.trim() ?? ''
  const [persistedInit] = useState<MistakesState>(() => readMistakesState())
  const activeTag = urlTag || persistedInit.activeTag

  const [items, setItems] = useState<MistakeItem[]>([])
  const [expandedId, setExpandedId] = useState<string | null>(persistedInit.expandedId)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api.getMistakes().then(setItems).catch((e) => setError(e.message))
  }, [])

  // Sync persisted tag into URL when returning via bare sidebar link
  useEffect(() => {
    if (!urlTag && persistedInit.activeTag) {
      setSearchParams({ tag: persistedInit.activeTag }, { replace: true })
    }
  }, [])

  useEffect(() => {
    try {
      sessionStorage.setItem(
        getMistakesStorageKey(),
        JSON.stringify({ activeTag, expandedId })
      )
    } catch {
      // ignore
    }
  }, [activeTag, expandedId])

  const tagCounts = useMemo(() => {
    const map = new Map<string, { tag: string; count: number }>()
    for (const item of items) {
      for (const rawTag of item.tags ?? []) {
        const tag = rawTag.trim()
        if (!tag) continue
        const key = tag.toLowerCase()
        const existing = map.get(key)
        if (existing) {
          existing.count += 1
        } else {
          map.set(key, { tag, count: 1 })
        }
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN')
    )
  }, [items])

  const displayedItems = useMemo(() => {
    if (!activeTag) return items
    const lower = activeTag.toLowerCase()
    return items.filter((m) => (m.tags ?? []).some((t) => t.trim().toLowerCase() === lower))
  }, [items, activeTag])

  function selectTag(tag: string) {
    setExpandedId(null)
    if (!tag) {
      try {
        sessionStorage.setItem(getMistakesStorageKey(), JSON.stringify({ activeTag: '', expandedId: null }))
      } catch {
        // ignore
      }
      setSearchParams({}, { replace: true })
    } else {
      setSearchParams({ tag }, { replace: true })
    }
  }

  async function startMistakeCram(targetIds?: string[]) {
    const ids = targetIds ?? displayedItems.slice(0, 20).map((m) => m.itemId)
    if (ids.length === 0) return
    try {
      setBusy(true)
      setError('')
      const res = await api.createSession({
        mode: 'Cram',
        itemIds: ids,
        mistakesOnly: true,
        updateFsrs: true,
      })
      const returnTo = activeTag ? `/mistakes?tag=${encodeURIComponent(activeTag)}` : '/mistakes'
      const returnState = { returnTo, returnLabel: '返回错题本' }
      saveStudyReturnTarget(res.id, returnState)
      setActiveStudySessionId(res.id)
      navigate(`/study/${res.id}`, { state: returnState })
    } catch (e: any) {
      setError(e.message ?? '创建强化复习会话失败')
    } finally {
      setBusy(false)
    }
  }

  const reviewHref = activeTag
    ? `/review?mistakesOnly=1&tag=${encodeURIComponent(activeTag)}`
    : '/review?mistakesOnly=1'

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl md:text-2xl font-extrabold dt-heading dt-page-title">错题本</h1>
        {displayedItems.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                navigate(reviewHref, {
                  state: {
                    returnTo: activeTag ? `/mistakes?tag=${encodeURIComponent(activeTag)}` : '/mistakes',
                    returnLabel: '返回错题本',
                  },
                })
              }
              className="dt-btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs md:text-sm"
            >
              <BookOpen className="w-4 h-4" />
              速览错题
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => startMistakeCram()}
              className="dt-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs md:text-sm disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              强化抽查 ({Math.min(20, displayedItems.length)})
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="dt-panel p-3 text-sm" style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}>
          {error}
        </div>
      )}

      {(tagCounts.length > 0 || activeTag) && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => selectTag('')}
            className="px-3 py-1 text-xs font-bold cursor-pointer transition"
            style={{
              backgroundColor: !activeTag ? 'var(--accent)' : 'var(--bg-surface)',
              color: !activeTag ? 'var(--accent-text)' : 'var(--text-primary)',
              border: '1.5px solid var(--border-color)',
              borderRadius: 'var(--radius-btn)',
            }}
          >
            全部 ({items.length})
          </button>
          {tagCounts.map(({ tag, count }) => {
            const isSelected = activeTag.toLowerCase() === tag.toLowerCase()
            return (
              <button
                key={tag}
                type="button"
                onClick={() => selectTag(tag)}
                className="px-3 py-1 text-xs font-bold cursor-pointer transition"
                style={{
                  backgroundColor: isSelected ? 'var(--danger)' : 'var(--danger-soft)',
                  color: isSelected ? 'var(--danger-text)' : 'var(--danger)',
                  border: '1.5px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                }}
              >
                #{tag} ({count})
              </button>
            )
          })}
        </div>
      )}

      <div className="dt-panel dt-divider overflow-hidden">
        {displayedItems.length === 0 ? (
          <div className="p-14 text-center space-y-2.5 dt-screentone">
            {activeTag ? (
              <>
                <CheckCircle2 className="w-9 h-9 mx-auto" style={{ color: 'var(--success)' }} />
                <div className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  「#{activeTag}」已全部掌握
                </div>
                <button
                  type="button"
                  onClick={() => selectTag('')}
                  className="dt-btn-secondary px-3.5 py-1.5 text-xs"
                >
                  查看全部
                </button>
              </>
            ) : (
              <>
                <AlertTriangle className="w-9 h-9 mx-auto" style={{ color: 'var(--accent)' }} />
                <div className="text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  暂无待攻克错题
                </div>
              </>
            )}
          </div>
        ) : (
          displayedItems.map((m) => {
            const isOpen = expandedId === m.itemId
            const { ReferenceView } = getModuleView(m.moduleType)
            return (
              <div key={m.itemId}>
                <div className="px-4 py-3.5 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : m.itemId)}
                    className="min-w-0 flex-1 flex items-center gap-2.5 text-left cursor-pointer"
                    aria-expanded={isOpen}
                  >
                    <span className="font-semibold text-sm truncate min-w-0 flex-1">{m.title}</span>
                    <span className="text-xs shrink-0 hidden md:inline max-w-[140px] truncate" style={{ color: 'var(--text-secondary)' }}>
                      {m.deckName}
                    </span>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className="px-2 py-0.5 text-[11px] font-bold tabular-nums shrink-0"
                      style={{
                        backgroundColor: m.consecutiveCorrect > 0 ? 'var(--success-soft)' : 'var(--bg-surface-alt)',
                        color: m.consecutiveCorrect > 0 ? 'var(--success)' : 'var(--text-secondary)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 'var(--radius-btn)',
                      }}
                      title="连续答对移出进度"
                    >
                      {m.consecutiveCorrect}/{m.requiredConsecutiveCorrect}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => startMistakeCram([m.itemId])}
                      className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-50 shrink-0"
                    >
                      <Play className="w-3 h-3" />
                      抽查
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : m.itemId)}
                      className="p-1 cursor-pointer shrink-0"
                      style={{ color: 'var(--text-secondary)' }}
                      aria-label={isOpen ? '收起错题详情' : '展开错题详情'}
                      aria-expanded={isOpen}
                    >
                      {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div
                    className="px-4 pb-4 pt-3 border-t space-y-3"
                    style={{
                      backgroundColor: 'var(--bg-surface-alt)',
                      borderColor: 'var(--border-color)',
                    }}
                  >
                    {(m.lastMissedPoints && m.lastMissedPoints.length > 0) || m.lastUserAnswer ? (
                      <div
                        className="p-3 text-xs space-y-1.5"
                        style={{
                          backgroundColor: 'var(--danger-soft)',
                          border: '1.5px solid var(--border-color)',
                          borderRadius: 'var(--radius-btn)',
                        }}
                      >
                        {m.lastUserAnswer && (
                          <div style={{ color: 'var(--text-primary)' }}>
                            <b>上次作答：</b>{m.lastUserAnswer}
                          </div>
                        )}
                        {m.lastMissedPoints && m.lastMissedPoints.length > 0 && (
                          <div style={{ color: 'var(--danger)' }}>
                            <b>上次遗漏：</b>{m.lastMissedPoints.join('；')}
                          </div>
                        )}
                      </div>
                    ) : null}

                    {m.payload && <ReferenceView payload={m.payload} />}

                    <div
                      className="pt-2 border-t flex flex-wrap items-center gap-2.5 text-xs"
                      style={{ borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
                    >
                      <span>{m.deckName}</span>
                      {m.lapses > 0 && <span style={{ color: 'var(--danger)' }}>遗忘 {m.lapses} 次</span>}
                      {m.lastScore != null && <span>上次 {Math.round(m.lastScore * 100)} 分</span>}
                      {(m.tags ?? []).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => selectTag(t)}
                          className="cursor-pointer hover:underline"
                          style={{ color: 'var(--accent)' }}
                        >
                          #{t}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
