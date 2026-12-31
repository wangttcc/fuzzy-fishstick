import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import { streamAgentChat } from '../api/client'
import { getRuntimeScopeKey, subscribeRuntimeConfig } from '../api/runtimeConfig'
import type { AgentClientAction, AgentToolStep, ChatMessage } from '../types'

export interface AgentUiMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  steps: AgentToolStep[]
  actions: AgentClientAction[]
  streaming?: boolean
  error?: string
}

interface PersistedAgentState {
  messages: AgentUiMessage[]
  input: string
  openSteps: Record<string, boolean>
}

const STORAGE_PREFIX = 'dteacher_agent_chat:'

function getStorageKey(scopeKey: string): string {
  return `${STORAGE_PREFIX}${scopeKey}`
}

function readPersistedState(scopeKey: string): PersistedAgentState {
  try {
    const raw = sessionStorage.getItem(getStorageKey(scopeKey))
    if (!raw) return { messages: [], input: '', openSteps: {} }
    const parsed = JSON.parse(raw) as Partial<PersistedAgentState>
    const messages = Array.isArray(parsed.messages)
      ? parsed.messages
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
          .map((m) => ({
            ...m,
            streaming: false,
            steps: Array.isArray(m.steps) ? m.steps : [],
            actions: Array.isArray(m.actions) ? m.actions : [],
          }))
      : []
    return {
      messages,
      input: typeof parsed.input === 'string' ? parsed.input : '',
      openSteps:
        parsed.openSteps && typeof parsed.openSteps === 'object' ? parsed.openSteps : {},
    }
  } catch {
    return { messages: [], input: '', openSteps: {} }
  }
}

interface AgentChatContextValue {
  messages: AgentUiMessage[]
  input: string
  setInput: Dispatch<SetStateAction<string>>
  busy: boolean
  openSteps: Record<string, boolean>
  toggleSteps: (id: string) => void
  sendMessage: (rawText?: string) => Promise<void>
  stopGeneration: () => void
  clearChat: () => void
}

const AgentChatContext = createContext<AgentChatContextValue | null>(null)

export function AgentChatProvider({ children }: { children: ReactNode }) {
  const scopeKeyRef = useRef<string>(getRuntimeScopeKey())
  const initialRef = useRef<PersistedAgentState | null>(null)
  if (!initialRef.current) {
    initialRef.current = readPersistedState(scopeKeyRef.current)
  }

  const [messages, setMessages] = useState<AgentUiMessage[]>(initialRef.current.messages)
  const [input, setInput] = useState<string>(initialRef.current.input)
  const [busy, setBusy] = useState<boolean>(false)
  const [openSteps, setOpenSteps] = useState<Record<string, boolean>>(initialRef.current.openSteps)

  const messagesRef = useRef(messages)
  messagesRef.current = messages
  const inputRef = useRef(input)
  inputRef.current = input
  const busyRef = useRef(busy)
  busyRef.current = busy

  const abortRef = useRef<AbortController | null>(null)
  const runEpochRef = useRef(0)

  // Persist finished messages, draft input, and openSteps
  useEffect(() => {
    try {
      const saveableMessages = messages
        .filter((m) => !(m.role === 'assistant' && m.streaming && !m.content && m.steps.length === 0))
        .map((m) => ({ ...m, streaming: false }))
      const payload: PersistedAgentState = {
        messages: saveableMessages.slice(-60),
        input,
        openSteps,
      }
      sessionStorage.setItem(getStorageKey(scopeKeyRef.current), JSON.stringify(payload))
    } catch {
      // ignore storage errors
    }
  }, [messages, input, openSteps])

  // Reset and abort when runtime mode/serverUrl changes
  useEffect(() => {
    return subscribeRuntimeConfig((cfg) => {
      const nextScope = getRuntimeScopeKey(cfg)
      if (nextScope === scopeKeyRef.current) return
      runEpochRef.current++
      abortRef.current?.abort()
      abortRef.current = null
      scopeKeyRef.current = nextScope
      const nextState = readPersistedState(nextScope)
      setMessages(nextState.messages)
      setInput(nextState.input)
      setOpenSteps(nextState.openSteps)
      setBusy(false)
    })
  }, [])

  const toggleSteps = useCallback((id: string) => {
    setOpenSteps((prev) => ({ ...prev, [id]: !prev[id] }))
  }, [])

  const stopGeneration = useCallback(() => {
    runEpochRef.current++
    abortRef.current?.abort()
    abortRef.current = null
    setMessages((prev) =>
      prev.map((m) =>
        m.streaming
          ? {
              ...m,
              streaming: false,
              content: m.content || '（已停止生成）',
            }
          : m
      )
    )
    setBusy(false)
  }, [])

  const clearChat = useCallback(() => {
    runEpochRef.current++
    abortRef.current?.abort()
    abortRef.current = null
    setBusy(false)
    setMessages([])
    setOpenSteps({})
    setInput('')
    try {
      sessionStorage.removeItem(getStorageKey(scopeKeyRef.current))
    } catch {
      // ignore
    }
  }, [])

  const sendMessage = useCallback(async (rawText?: string) => {
    const text = (rawText ?? inputRef.current).trim()
    if (!text || busyRef.current) return

    const epoch = ++runEpochRef.current
    const history: ChatMessage[] = messagesRef.current
      .filter((m) => !m.error && m.content.trim() && m.content !== '（已停止生成）')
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
          if (epoch !== runEpochRef.current) return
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
      if (epoch !== runEpochRef.current) return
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
      if (epoch === runEpochRef.current) {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m))
        )
        setBusy(false)
        abortRef.current = null
      }
    }
  }, [])

  return (
    <AgentChatContext.Provider
      value={{
        messages,
        input,
        setInput,
        busy,
        openSteps,
        toggleSteps,
        sendMessage,
        stopGeneration,
        clearChat,
      }}
    >
      {children}
    </AgentChatContext.Provider>
  )
}

export function useAgentChat() {
  const ctx = useContext(AgentChatContext)
  if (!ctx) throw new Error('useAgentChat must be used inside AgentChatProvider')
  return ctx
}
