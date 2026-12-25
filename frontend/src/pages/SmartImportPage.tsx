import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Upload,
  FileText,
  Sparkles,
  CheckCircle2,
  Trash2,
  ChevronDown,
  ChevronUp,
  Play,
  Library,
  AlertCircle,
  Loader2,
  Zap,
  XCircle,
} from 'lucide-react'
import { api } from '../api/client'
import type { DeckSummary, LearningModuleMeta } from '../types'
import { getModuleView } from '../modules/registry'
import { useImportJob } from '../context/ImportJobContext'
import { WhaleProgressBar } from '../components/WhaleProgressBar'

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function SmartImportPage() {
  const navigate = useNavigate()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const {
    activeJob,
    cards,
    commitResult,
    firstTargetDeckId,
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
  } = useImportJob()

  const [decks, setDecks] = useState<DeckSummary[]>([])
  const [modules, setModules] = useState<LearningModuleMeta[]>([])

  const [dragging, setDragging] = useState(false)
  const [committing, setCommitting] = useState(false)

  useEffect(() => {
    Promise.all([api.getDecks(), api.getModules()])
      .then(([dk, md]) => {
        setDecks(dk)
        setModules(md)
        if (dk.length > 0) {
          setTargetDeckId((current) => (current && dk.some((d) => d.id === current) ? current : dk[0].id))
        }
      })
      .catch((e) => setError(e.message))
  }, [setError, setTargetDeckId])

  function handleFilePicked(file: File | null) {
    if (!file) return
    setSelectedFile(file)
    setInputSource('file')
    setError('')
  }

  function resolveProviderModel(): { provider?: string; model?: string } {
    if (engineChoice === 'deepseek-reasoner') return { provider: 'deepseek', model: 'deepseek-reasoner' }
    return { provider: 'deepseek', model: 'deepseek-chat' }
  }

  async function handleStartAsyncParse() {
    if (inputSource === 'file' && !selectedFile) {
      setError('请先上传 Markdown/TXT/CSV/JSON 文档，或切换到「粘贴文本」。')
      return
    }
    if (inputSource === 'paste' && !pasteContent.trim()) {
      setError('请先粘贴学习笔记内容，或切换到「上传文档」。')
      return
    }

    const autoDetect = mode === 'auto'
    const { provider, model } = resolveProviderModel()

    try {
      if (inputSource === 'file' && selectedFile) {
        await startFileJob({
          file: selectedFile,
          useAiSplit,
          autoDetectModule: autoDetect,
          deckId: !autoDetect && targetDeckId ? targetDeckId : null,
          provider,
          model,
          decks,
        })
      } else {
        await startTextJob({
          content: pasteContent,
          format: 'markdown',
          useAiSplit,
          autoDetectModule: autoDetect,
          deckId: !autoDetect && targetDeckId ? targetDeckId : null,
          provider,
          model,
          decks,
        })
      }
    } catch (e: any) {
      setError(e.message ?? '启动解析任务失败')
    }
  }

  const selectedCards = cards.filter((c) => c.selected)
  const isRunning = activeJob?.status === 'running'
  const canStartParse = inputSource === 'file' ? Boolean(selectedFile) : Boolean(pasteContent.trim())

  async function handleCommit() {
    setCommitting(true)
    try {
      const res = await commitSelected({
        defaultDeckId: mode === 'target' && targetDeckId ? targetDeckId : null,
        autoCreateDecks,
      })
      if (res) {
        clearDraftInputs()
        const refreshed = await api.getDecks()
        setDecks(refreshed)
      }
    } catch (e: any) {
      setError(e.message ?? '入库失败')
    } finally {
      setCommitting(false)
    }
  }

  async function handleStudyImported() {
    try {
      const res = await api.createSession({
        mode: 'Daily',
        deckId: firstTargetDeckId || undefined,
      })
      navigate(`/study/${res.id}`)
    } catch (e: any) {
      setError(e.message ?? '创建抽查会话失败')
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold dt-heading dt-page-title flex items-center gap-2">
          <Sparkles className="w-6 h-6" style={{ color: 'var(--accent)' }} />
          智能文档导入（后台并发异步）
        </h1>
        <p className="text-sm mt-1 dt-page-subtitle">
          上传文档后立即转入后台多片并发解析（DeepSeek），你可随时切换去刷题，解析好伴读小助手会通知你
        </p>
      </div>

      {error && (
        <div className="dt-panel p-3.5 text-sm flex items-start gap-2" style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}>
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {activeJob?.warning && (
        <div className="dt-panel p-3.5 text-sm flex items-start gap-2" style={{ backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}>
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{activeJob.warning}</span>
        </div>
      )}

      {/* Commit success banner */}
      {commitResult && (
        <div className="dt-panel p-5 space-y-3" style={{ backgroundColor: 'var(--success-soft)' }}>
          <div className="flex items-center gap-2 font-bold" style={{ color: 'var(--success)' }}>
            <CheckCircle2 className="w-5 h-5" />
            成功转化为题库：已入库 {commitResult.imported} 条知识点
            {commitResult.failed > 0 && <span className="text-sm">（失败 {commitResult.failed} 条）</span>}
          </div>
          {commitResult.createdDecks.length > 0 && (
            <div className="text-xs" style={{ color: 'var(--text-primary)' }}>
              自动新建卡组：{commitResult.createdDecks.map((d) => `「${d.name}」`).join('、')}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleStudyImported} className="dt-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm">
              <Play className="w-4 h-4" />
              立即抽查新导入题目
            </button>
            <button type="button" onClick={() => navigate('/decks')} className="dt-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-sm">
              <Library className="w-4 h-4" />
              前往知识库查看
            </button>
          </div>
        </div>
      )}

      {/* Live Background Job Progress Card */}
      {activeJob && (
        <div className="dt-panel p-5 space-y-3 dt-screentone">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold">
              {isRunning ? (
                <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--accent)' }} />
              ) : (
                <CheckCircle2 className="w-4 h-4" style={{ color: 'var(--success)' }} />
              )}
              <span>
                {isRunning ? '正在后台并发异步解析...' : activeJob.status === 'cancelled' ? '任务已取消' : '解析完成！'}
              </span>
              {activeJob.fileName && <span className="text-xs font-normal opacity-75">({activeJob.fileName})</span>}
            </div>
            <div className="flex items-center gap-2 text-xs">
              {activeJob.usedModel && (
                <span
                  className="px-2 py-0.5 font-bold"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    border: '1.5px solid var(--border-color)',
                    borderRadius: 'var(--radius-btn)',
                  }}
                >
                  {activeJob.usedModel}
                </span>
              )}
              <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>
                {(activeJob.elapsedMs / 1000).toFixed(1)}s
              </span>
              {isRunning ? (
                <button type="button" onClick={cancelActiveJob} className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs">
                  <XCircle className="w-3.5 h-3.5" />
                  取消
                </button>
              ) : (
                <button type="button" onClick={clearJob} className="dt-btn-secondary px-2.5 py-1 text-xs">
                  清空任务
                </button>
              )}
            </div>
          </div>

          <WhaleProgressBar
            label={`分片进度（已提取 ${cards.length} 条）`}
            value={activeJob.completedChunks}
            max={Math.max(1, activeJob.totalChunks)}
          />

          {isRunning && (
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              💡 你可以放心切换到左侧「学习计划」或「知识题库」继续学习，解析结果会实时流式出现在下方，全部完成后鲸鱼娘会喊你回来一键入库！
            </div>
          )}
        </div>
      )}

      {/* Upload & Options Card */}
      <div className="dt-panel p-4 md:p-6 space-y-4 md:space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setInputSource('file')}
            className={`${
              inputSource === 'file' ? 'dt-btn-primary' : 'dt-btn-secondary'
            } inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold cursor-pointer`}
          >
            <Upload className="w-3.5 h-3.5" />
            上传文档
            {selectedFile && (
              <span className="px-1.5 py-0.5 text-[10px] rounded bg-white/25">已选文件</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setInputSource('paste')}
            className={`${
              inputSource === 'paste' ? 'dt-btn-primary' : 'dt-btn-secondary'
            } inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold cursor-pointer`}
          >
            <FileText className="w-3.5 h-3.5" />
            粘贴文本
            {pasteContent.trim().length > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] rounded bg-white/25">已输入文本</span>
            )}
          </button>
          <span className="text-[11px] ml-auto" style={{ color: 'var(--text-secondary)' }}>
            切换来源会保留已选文件与已输入文本
          </span>
        </div>

        {inputSource === 'file' ? (
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              handleFilePicked(e.dataTransfer.files?.[0] ?? null)
            }}
            onClick={() => fileInputRef.current?.click()}
            className="border-2 border-dashed p-7 text-center cursor-pointer transition"
            style={{
              borderColor: dragging ? 'var(--accent)' : 'var(--border-color)',
              backgroundColor: dragging ? 'var(--accent-soft)' : 'var(--bg-app)',
              borderRadius: 'var(--radius-card)',
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.txt,.csv,.json"
              className="hidden"
              onChange={(e) => {
                handleFilePicked(e.target.files?.[0] ?? null)
                e.target.value = ''
              }}
            />
            {selectedFile ? (
              <div className="space-y-1.5">
                <FileText className="w-9 h-9 mx-auto" style={{ color: 'var(--accent)' }} />
                <div className="font-bold">{selectedFile.name}</div>
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  {formatFileSize(selectedFile.size)} · 点击可更换文件
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Upload className="w-9 h-9 mx-auto" style={{ color: 'var(--accent)' }} />
                <div className="font-bold">拖拽 Markdown 文档到这里，或点击选择文件</div>
                <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                  支持 .md / .markdown / .txt / .csv / .json（最大 2 MB）
                </div>
              </div>
            )}
          </div>
        ) : (
          <textarea
            value={pasteContent}
            onChange={(e) => setPasteContent(e.target.value)}
            rows={7}
            placeholder="在此粘贴你的学习笔记、面试总结、算法笔记或单词表..."
            className="dt-input w-full px-3.5 py-2.5 text-sm font-mono"
          />
        )}

        <div className="grid md:grid-cols-2 gap-4 pt-3 border-t" style={{ borderColor: 'var(--border-color)' }}>
          <div className="space-y-2.5">
            <div className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>识别与归类模式</div>
            <div className="flex flex-col gap-2 text-sm">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="radio" name="importMode" checked={mode === 'auto'} onChange={() => setMode('auto')} />
                <span>✨ 全自动识别知识点与学科（推荐）</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="radio" name="importMode" checked={mode === 'target'} onChange={() => setMode('target')} />
                <span>🎯 导入到指定卡组</span>
              </label>
              {mode === 'target' && (
                <select value={targetDeckId} onChange={(e) => setTargetDeckId(e.target.value)} className="dt-input px-3 py-1.5 text-sm">
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d.moduleType})</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold flex items-center gap-1" style={{ color: 'var(--text-secondary)' }}>
                  <Zap className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                  解析模型引擎
                </span>
              </div>
              <select
                value={engineChoice}
                onChange={(e) => setEngineChoice(e.target.value as any)}
                className="dt-input w-full px-3 py-1.5 text-sm"
              >
                <option value="deepseek-chat">🐋 DeepSeek Chat (deepseek-chat · 常规推荐，省钱快速)</option>
                <option value="deepseek-reasoner">🧠 DeepSeek Reasoner (deepseek-reasoner · 深度推理精炼，消耗较高)</option>
              </select>
            </div>

            <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
              <input type="checkbox" checked={useAiSplit} onChange={(e) => setUseAiSplit(e.target.checked)} />
              启用 AI 智能拆分与结构化提炼
            </label>

            <button
              type="button"
              disabled={isRunning || !canStartParse}
              onClick={handleStartAsyncParse}
              className="dt-btn-primary w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm"
            >
              <Sparkles className="w-4 h-4" />
              开始后台异步解析
            </button>
          </div>
        </div>
      </div>

      {/* Preview Cards (streams live as chunks complete!) */}
      {cards.length > 0 && (
        <div className="space-y-4">
          <div className="dt-panel p-4 flex flex-wrap items-center justify-between gap-3 sticky top-4 z-20">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-bold">
                已提取 {cards.length} 条 · 已勾选 <span style={{ color: 'var(--accent)' }}>{selectedCards.length}</span> 条
              </span>
              <button type="button" onClick={() => toggleAll(true)} className="text-xs font-bold underline cursor-pointer" style={{ color: 'var(--accent)' }}>
                全选
              </button>
              <button type="button" onClick={() => toggleAll(false)} className="text-xs underline cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
                全不选
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                <input type="checkbox" checked={autoCreateDecks} onChange={(e) => setAutoCreateDecks(e.target.checked)} />
                自动创建推荐卡组
              </label>
              <button
                type="button"
                disabled={committing || isRunning || selectedCards.length === 0}
                onClick={handleCommit}
                className="dt-btn-primary inline-flex items-center gap-1.5 px-5 py-2 text-sm"
              >
                {committing ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                {isRunning ? '等待解析完成...' : `一键转化为题库（加入 ${selectedCards.length} 条）`}
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {cards.map((card) => {
              const { ReferenceView } = getModuleView(card.moduleType)
              return (
                <div key={card._key} className={`dt-panel p-4 space-y-3 ${card.selected ? '' : 'opacity-60'}`}>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={card.selected}
                      onChange={(e) => updateCard(card._key, { selected: e.target.checked })}
                      className="w-4 h-4"
                    />
                    <input
                      type="text"
                      value={card.title}
                      onChange={(e) => updateCard(card._key, { title: e.target.value })}
                      className="dt-input flex-1 min-w-0 w-full sm:w-auto font-bold text-sm px-2.5 py-1"
                    />
                    <select
                      value={card.moduleType}
                      onChange={(e) => updateCard(card._key, { moduleType: e.target.value })}
                      className="dt-input px-2 py-1 text-xs"
                    >
                      {modules.map((m) => (
                        <option key={m.moduleType} value={m.moduleType}>{m.displayName}</option>
                      ))}
                    </select>
                    <select
                      value={card.targetDeckValue}
                      onChange={(e) => updateCard(card._key, { targetDeckValue: e.target.value })}
                      className="dt-input px-2 py-1 text-xs max-w-full sm:max-w-[200px]"
                    >
                      {card.suggestedDeckName && !card.suggestedDeckId && (
                        <option value={`__auto__::${card.suggestedDeckName}`}>✨ 自动新建：{card.suggestedDeckName}</option>
                      )}
                      {decks.map((d) => (
                        <option key={d.id} value={d.id}>卡组：{d.name}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => updateCard(card._key, { expanded: !card.expanded })}
                      className="dt-btn-secondary inline-flex items-center gap-0.5 px-2 py-1 text-xs"
                    >
                      {card.expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      {card.expanded ? '收起' : '预览'}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeCard(card._key)}
                      className="p-1.5 cursor-pointer"
                      style={{ color: 'var(--danger)' }}
                      title="移除此条"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {card.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pl-6">
                      {card.tags.map((t, i) => (
                        <span
                          key={i}
                          className="px-2 py-0.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            border: '1px solid var(--border-color)',
                            borderRadius: 'var(--radius-btn)',
                          }}
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}

                  {card.expanded && (
                    <div className="dt-panel-alt ml-6 p-3.5">
                      <ReferenceView payload={card.payload} />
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
