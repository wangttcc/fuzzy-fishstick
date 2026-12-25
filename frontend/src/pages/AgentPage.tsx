import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bot, Send, Trash2, ChevronDown, ChevronUp, ArrowRight, Loader2, Wrench } from 'lucide-react'
import { streamAgentChat } from '../api/client'
import { MarkdownContent } from '../components/MarkdownContent'
import type { AgentClientAction, AgentToolStep, ChatMessage } from '../types'

interface AgentUiMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  steps: AgentToolStep[]
  actions: AgentClientAction[]
  streaming?: boolean
  error?: string
}

const STARTER_PROMPTS = [
  '分析我的薄弱点并拉 10 题抽查',
  '今天最该复习什么？',
  '帮我找高遗忘错题开速览',
]

function prettyJson(raw?: string): string {
  if (!raw) return ''
  try {
    return JSON.stringify(JSON.parse(raw), null, 2)
  } catch {
    return raw
  }
}

export function AgentPage() {
  const navigate = useNavigate()
  const [messages, setMessages] = useState<AgentUiMessage[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [openSteps, setOpenSteps] = useState<Record<string, boolean>>({})
  const abortRef = useRef<AbortController | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  useEffect(() => {
    return () => abortRef.current?.abort()
  }, [])

  async function sendMessage(rawText?: string) {
    const text = (rawText ?? input).trim()
    if (!text || busy) return

    const history: ChatMessage[] = messages
      .filter((m) => !m.error && m.content.trim())
      .map((m) => ({ role: m.role, content: m.content }))

    const userMsg: AgentUiMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: text,
      steps: [],
      actions: [],
    }
    const assistantId = `a-${Date.now()}`
    const assistantMsg: AgentUiMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      steps: [],
      actions: [],
      streaming: true,
    }

    setInput('')
    setMessages((prev) => [...prev, userMsg, assistantMsg])
    setBusy(true)

    const ac = new AbortController()
    abortRef.current = ac

    try {
      await streamAgentChat(
        { history, message: text },
        (ev) => {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== assistantId) return m
              if (ev.type === 'tool_call') {
                return {
                  ...m,
                  steps: [
                    ...m.steps,
                    {
                      toolName: ev.toolName ?? '',
                      toolLabel: ev.toolLabel ?? ev.toolName ?? '工具',
                      argumentsJson: ev.argumentsJson ?? '{}',
                    },
                  ],
                }
              }
              if (ev.type === 'tool_result') {
                const steps = [...m.steps]
                const idx = steps.findIndex(
                  (s) => s.toolName === (ev.toolName ?? '') && s.resultJson === undefined
                )
                if (idx >= 0) {
                  steps[idx] = { ...steps[idx], resultJson: ev.resultJson ?? '' }
                }
                return { ...m, steps }
              }
              if (ev.type === 'action' && ev.action) {
                return { ...m, actions: [...m.actions, ev.action] }
              }
              if (ev.type === 'delta' && ev.text) {
                return { ...m, content: m.content + ev.text }
              }
              if (ev.type === 'error') {
                return { ...m, error: ev.error ?? '请求失败', streaming: false }
              }
              if (ev.type === 'done') {
                return { ...m, streaming: false }
              }
              return m
            })
          )
        },
        ac.signal
      )
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, error: e?.message ?? '连接失败', streaming: false }
              : m
          )
        )
      }
    } finally {
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m))
      )
      setBusy(false)
    }
  }

  function handleClear() {
    abortRef.current?.abort()
    setBusy(false)
    setMessages([])
    setOpenSteps({})
  }

  return (
    <div className="flex flex-col h-[calc(100dvh-11rem)] md:h-[calc(100dvh-5rem)] max-w-3xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between pb-3 shrink-0">
        <div className="flex items-center gap-2">
          <Bot className="w-5 h-5" style={{ color: 'var(--accent)' }} />
          <h1 className="text-xl md:text-2xl font-extrabold dt-heading dt-page-title">D老师助教</h1>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
          >
            <Trash2 className="w-3.5 h-3.5" />
            清空
          </button>
        )}
      </div>

      {/* Messages area */}
      <div className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-1 pb-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-4 text-center py-8">
            <div
              className="w-12 h-12 flex items-center justify-center"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent)',
                border: 'var(--border-width) solid var(--border-color)',
                borderRadius: 'var(--radius-card)',
              }}
            >
              <Bot className="w-6 h-6" />
            </div>
            <div className="flex flex-wrap justify-center gap-2 max-w-xl">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="dt-btn-secondary px-3.5 py-2 text-xs md:text-sm"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'} gap-2`}>
              {m.role === 'user' ? (
                <div
                  className="max-w-[85%] px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap"
                  style={{
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-text)',
                    border: 'var(--border-width) solid var(--border-color)',
                    borderRadius: 'var(--radius-card)',
                  }}
                >
                  {m.content}
                </div>
              ) : (
                <div className="w-full max-w-[92%] space-y-2">
                  {/* Collapsible tool call trace (clean by default, inspectable when clicked) */}
                  {m.steps.length > 0 && (
                    <div className="dt-panel-alt overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenSteps((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                        }
                        className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold cursor-pointer"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Wrench className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                          已调用 {m.steps.length} 个工具
                        </span>
                        {openSteps[m.id] ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                      {openSteps[m.id] && (
                        <div
                          className="border-t divide-y text-[11px] font-mono"
                          style={{ borderColor: 'var(--border-color)' }}
                        >
                          {m.steps.map((step, i) => (
                            <div key={i} className="p-2.5 space-y-1.5">
                              <div className="font-bold font-sans" style={{ color: 'var(--text-primary)' }}>
                                {i + 1}. {step.toolLabel} ({step.toolName})
                              </div>
                              <pre
                                className="p-2 overflow-x-auto rounded"
                                style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)' }}
                              >
                                {prettyJson(step.argumentsJson)}
                              </pre>
                              {step.resultJson !== undefined && (
                                <pre
                                  className="p-2 overflow-x-auto max-h-40 rounded"
                                  style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
                                >
                                  {prettyJson(step.resultJson)}
                                </pre>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Assistant reply */}
                  {(m.content || m.streaming || m.error) && (
                    <div className="dt-panel px-4 py-3.5 text-sm leading-relaxed">
                      {m.error ? (
                        <span style={{ color: 'var(--danger)' }}>{m.error}</span>
                      ) : m.content ? (
                        <MarkdownContent content={m.content} />
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          思考中...
                        </span>
                      )}
                    </div>
                  )}

                  {/* Action cards */}
                  {m.actions.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {m.actions.map((act, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => navigate(act.targetPath)}
                          className="dt-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs md:text-sm"
                        >
                          <span>{act.label}</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input box */}
      <div className="dt-panel p-2 flex items-end gap-2 shrink-0">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void sendMessage()
            }
          }}
          rows={1}
          placeholder="问学情、找错题或让助教帮你组一套题..."
          className="flex-1 bg-transparent outline-none resize-none px-2.5 py-2 text-sm max-h-28"
          style={{ color: 'var(--text-primary)' }}
        />
        <button
          type="button"
          disabled={busy || !input.trim()}
          onClick={() => void sendMessage()}
          className="dt-btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1 shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
          发送
        </button>
      </div>
    </div>
  )
}
