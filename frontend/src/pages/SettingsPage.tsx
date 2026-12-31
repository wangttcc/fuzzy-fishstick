import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, XCircle, Download, Activity, Palette, Type, Sparkles, Eye, EyeOff, Trash2, Smartphone, Laptop, Receipt, RefreshCw, ExternalLink, Info, CalendarDays } from 'lucide-react'
import { api, testLanServer, triggerBackupDownload } from '../api/client'
import {
  getRuntimeConfig,
  saveRuntimeConfig,
  type AppRunMode,
} from '../api/runtimeConfig'
import type { AiConnectionTestResult, AiUsageSummary, DeepSeekBalanceResult, SettingsResponse } from '../types'
import { useTheme, THEMES, FONTS, COMPANIONS } from '../context/ThemeContext'
import { useCompanion } from '../context/CompanionContext'

interface SettingsDraft {
  dailyNewLimit?: string
  targetRetention?: string
  dsBaseUrl?: string
  dsChatModel?: string
  dsReasonerModel?: string
}

const SETTINGS_DRAFT_KEY = 'dteacher_settings_draft'

function readSettingsDraft(): SettingsDraft {
  try {
    const raw = sessionStorage.getItem(SETTINGS_DRAFT_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as SettingsDraft
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeSettingsDraft(patch: SettingsDraft): void {
  try {
    const next: SettingsDraft = { ...readSettingsDraft(), ...patch }
    Object.keys(next).forEach((k) => {
      const key = k as keyof SettingsDraft
      if (next[key] === undefined) delete next[key]
    })
    if (Object.keys(next).length === 0) {
      sessionStorage.removeItem(SETTINGS_DRAFT_KEY)
    } else {
      sessionStorage.setItem(SETTINGS_DRAFT_KEY, JSON.stringify(next))
    }
  } catch {
    // ignore
  }
}

function clearSettingsDraftKeys(keys: (keyof SettingsDraft)[]): void {
  try {
    const next: SettingsDraft = { ...readSettingsDraft() }
    for (const k of keys) delete next[k]
    if (Object.keys(next).length === 0) {
      sessionStorage.removeItem(SETTINGS_DRAFT_KEY)
    } else {
      sessionStorage.setItem(SETTINGS_DRAFT_KEY, JSON.stringify(next))
    }
  } catch {
    // ignore
  }
}

export function SettingsPage() {
  const navigate = useNavigate()
  const { theme, setTheme, font, setFont, companion, setCompanion } = useTheme()
  const { setDailyGoal } = useCompanion()
  const [settings, setSettings] = useState<SettingsResponse | null>(null)
  const [dailyNewLimitInput, setDailyNewLimitInput] = useState('')
  const [targetRetentionInput, setTargetRetentionInput] = useState('')
  const [deepSeekKeyInput, setDeepSeekKeyInput] = useState('')
  const [showDeepSeekKey, setShowDeepSeekKey] = useState(false)
  const [savingDs, setSavingDs] = useState(false)
  const [dsSavedMsg, setDsSavedMsg] = useState('')
  const [dsError, setDsError] = useState('')
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<AiConnectionTestResult | null>(null)
  const [usageOpen, setUsageOpen] = useState(false)
  const [loadingUsage, setLoadingUsage] = useState(false)
  const [balanceInfo, setBalanceInfo] = useState<DeepSeekBalanceResult | null>(null)
  const [usageSummary, setUsageSummary] = useState<AiUsageSummary | null>(null)
  const [usageError, setUsageError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')
  const [saveError, setSaveError] = useState('')

  // Runtime mode (Standalone Offline vs LAN PC Sync)
  const initialRt = getRuntimeConfig()
  const [runMode, setRunMode] = useState<AppRunMode>(initialRt.mode)
  const [serverUrlInput, setServerUrlInput] = useState(initialRt.serverUrl)
  const [lanTestMsg, setLanTestMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [testingLan, setTestingLan] = useState(false)
  const [pcLanAddresses, setPcLanAddresses] = useState<string[]>([])
  const reloadSeqRef = useRef(0)

  async function reloadSettingsForCurrentMode() {
    const seq = ++reloadSeqRef.current
    try {
      const [loaded, health] = await Promise.all([api.getSettings(), api.health().catch(() => null)])
      if (seq !== reloadSeqRef.current) return
      const draft = readSettingsDraft()
      setSettings({
        ...loaded,
        ai: {
          ...loaded.ai,
          baseUrl: draft.dsBaseUrl ?? loaded.ai.baseUrl,
          chatModel: draft.dsChatModel ?? loaded.ai.chatModel,
          reasonerModel: draft.dsReasonerModel ?? loaded.ai.reasonerModel,
        },
      })
      setDailyNewLimitInput(draft.dailyNewLimit ?? String(loaded.preferences.dailyNewLimit))
      setTargetRetentionInput(draft.targetRetention ?? String(loaded.preferences.targetRetention))
      setPcLanAddresses(health?.lanAddresses ?? [])
    } catch (e) {
      console.error(e)
    }
  }

  useEffect(() => {
    void reloadSettingsForCurrentMode()
  }, [])

  async function handleSwitchMode(nextMode: AppRunMode) {
    saveRuntimeConfig({ mode: nextMode })
    setRunMode(nextMode)
    setTestResult(null)
    setUsageOpen(false)
    setBalanceInfo(null)
    setUsageSummary(null)
    setLanTestMsg(null)
    await reloadSettingsForCurrentMode()
  }

  function handleSaveServerUrl() {
    const saved = saveRuntimeConfig({ serverUrl: serverUrlInput })
    setServerUrlInput(saved.serverUrl)
    setLanTestMsg({
      ok: true,
      text: saved.serverUrl ? `已保存电脑端地址：${saved.serverUrl}` : '已切换为当前同源地址 (/api)',
    })
    void reloadSettingsForCurrentMode()
  }

  async function handleTestLan() {
    try {
      setTestingLan(true)
      const res = await testLanServer(serverUrlInput)
      setLanTestMsg({ ok: res.ok, text: res.message })
    } finally {
      setTestingLan(false)
    }
  }

  async function handleSaveDeepSeek() {
    if (!settings) return
    setDsError('')
    setDsSavedMsg('')
    try {
      setSavingDs(true)
      const updated = await api.updateDeepSeekSettings({
        apiKey: deepSeekKeyInput.trim() || undefined,
        baseUrl: settings.ai.baseUrl,
        chatModel: settings.ai.chatModel,
        reasonerModel: settings.ai.reasonerModel,
      })
      setSettings({ ...settings, ai: updated })
      setDeepSeekKeyInput('')
      setTestResult(null)
      clearSettingsDraftKeys(['dsBaseUrl', 'dsChatModel', 'dsReasonerModel'])
      setDsSavedMsg('DeepSeek 配置已保存并立即生效')
      setTimeout(() => setDsSavedMsg(''), 3000)
    } catch (e: any) {
      setDsError(e.message ?? '保存 DeepSeek 配置失败')
    } finally {
      setSavingDs(false)
    }
  }

  async function handleClearDeepSeekKey() {
    if (!settings) return
    if (!confirm('确定清除应用内保存的自定义 DeepSeek API Key 吗？清除后将回退到 .env（若已配置）。')) return
    setDsError('')
    setDsSavedMsg('')
    try {
      setSavingDs(true)
      const updated = await api.updateDeepSeekSettings({ clearApiKey: true })
      setSettings({ ...settings, ai: updated })
      setDeepSeekKeyInput('')
      setTestResult(null)
      setDsSavedMsg('已清除自定义 DeepSeek 密钥')
      setTimeout(() => setDsSavedMsg(''), 3000)
    } catch (e: any) {
      setDsError(e.message ?? '清除密钥失败')
    } finally {
      setSavingDs(false)
    }
  }

  async function handleTestAi() {
    try {
      setTesting(true)
      const res = await api.testAi()
      setTestResult(res)
    } catch (e: any) {
      setTestResult({
        connected: false,
        latencyMs: 0,
        model: '',
        message: e.message ?? '测试失败',
      })
    } finally {
      setTesting(false)
    }
  }

  async function handleSave() {
    if (!settings) return
    setSaveError('')
    setSavedMsg('')

    const parsedLimit = Number(dailyNewLimitInput.trim())
    const parsedRetention = Number(targetRetentionInput.trim())
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 200) {
      setSaveError('每日新卡上限必须是 1~200 之间的整数')
      return
    }
    if (!Number.isFinite(parsedRetention) || parsedRetention < 0.7 || parsedRetention > 0.99) {
      setSaveError('目标记忆留存率必须在 0.7~0.99 之间')
      return
    }

    try {
      const updated = await api.updateSettings({
        ...settings.preferences,
        dailyNewLimit: parsedLimit,
        targetRetention: parsedRetention,
      })
      setSettings({ ...settings, preferences: updated })
      setDailyNewLimitInput(String(updated.dailyNewLimit))
      setTargetRetentionInput(String(updated.targetRetention))
      setDailyGoal(updated.dailyNewLimit)
      clearSettingsDraftKeys(['dailyNewLimit', 'targetRetention'])
      setSavedMsg('偏好设置已保存')
      setTimeout(() => setSavedMsg(''), 2500)
    } catch (e: any) {
      setSaveError(e.message ?? '保存偏好失败')
    }
  }

  async function loadUsageAndBalance() {
    setLoadingUsage(true)
    setUsageError('')
    try {
      const [bal, usage] = await Promise.all([api.getDeepSeekBalance(), api.getDeepSeekUsage()])
      setBalanceInfo(bal)
      setUsageSummary(usage)
    } catch (e: any) {
      setUsageError(e.message ?? '获取用量与余额失败')
    } finally {
      setLoadingUsage(false)
    }
  }

  async function handleToggleUsage() {
    const nextOpen = !usageOpen
    setUsageOpen(nextOpen)
    if (nextOpen) {
      await loadUsageAndBalance()
    }
  }

  async function handleClearUsageLogs() {
    if (!confirm('确定清空本机记录的 DeepSeek 调用明细吗？（不影响官方账单）')) return
    try {
      await api.clearDeepSeekUsage()
      await loadUsageAndBalance()
    } catch (e: any) {
      setUsageError(e.message ?? '清空记录失败')
    }
  }

  if (!settings) return <div className="py-12 text-center" style={{ color: 'var(--text-muted-on-app)' }}>加载设置中...</div>

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold dt-heading dt-page-title">外观主题、字体与系统设置</h1>
        <p className="text-sm mt-0.5 dt-page-subtitle">
          所有视觉设置实时生效并自动保存在本地
        </p>
      </div>

      {/* Runtime Mode Switcher (Standalone Offline vs LAN Sync) */}
      <div className="dt-panel p-5 space-y-4">
        <div>
          <h2 className="font-bold dt-heading flex items-center gap-1.5">
            <Smartphone className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            运行与数据模式
          </h2>
          <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
            支持「手机独立离线运行」与「连接电脑局域网同步」无缝切换，密钥仅保存在本机
          </p>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => void handleSwitchMode('standalone')}
            className="text-left p-3.5 cursor-pointer transition space-y-1"
            style={{
              backgroundColor: runMode === 'standalone' ? 'var(--accent-soft)' : 'var(--bg-surface)',
              border: runMode === 'standalone' ? '2.5px solid var(--accent)' : '2px solid var(--border-color)',
              borderRadius: 'var(--radius-btn)',
              boxShadow: runMode === 'standalone' ? 'var(--shadow-btn)' : 'none',
            }}
          >
            <div className="font-bold text-sm flex items-center gap-1.5">
              <Smartphone className="w-4 h-4" />
              手机独立运行（推荐）
            </div>
            <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              数据本地 IndexedDB 持久化，内置 FSRS v5 调度，无需电脑开机也能离线刷题；下方 DeepSeek 配置直接生效。
            </div>
          </button>

          <button
            type="button"
            onClick={() => void handleSwitchMode('lan')}
            className="text-left p-3.5 cursor-pointer transition space-y-1"
            style={{
              backgroundColor: runMode === 'lan' ? 'var(--accent-soft)' : 'var(--bg-surface)',
              border: runMode === 'lan' ? '2.5px solid var(--accent)' : '2px solid var(--border-color)',
              borderRadius: 'var(--radius-btn)',
              boxShadow: runMode === 'lan' ? 'var(--shadow-btn)' : 'none',
            }}
          >
            <div className="font-bold text-sm flex items-center gap-1.5">
              <Laptop className="w-4 h-4" />
              连接电脑局域网同步
            </div>
            <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              实时读写电脑 SQLite 题库（PC 桌面端保持留空即使用本机内置服务）。
            </div>
          </button>
        </div>

        {runMode === 'lan' && (
          <div className="dt-panel-alt p-4 space-y-3 text-sm">
            <label className="space-y-1 block">
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                电脑端服务地址（PC 桌面端留空即可；手机连电脑请填如 http://192.168.1.100:8000）
              </span>
              <input
                type="text"
                value={serverUrlInput}
                onChange={(e) => setServerUrlInput(e.target.value)}
                placeholder="http://192.168.1.100:8000"
                className="dt-input w-full px-3 py-2 text-xs font-mono"
              />
            </label>
            {pcLanAddresses.length > 0 && (
              <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                本机局域网 IP（需在 `.env` 开启 `ENABLE_LAN_ACCESS=true`）：
                <span className="font-mono font-bold ml-1" style={{ color: 'var(--text-primary)' }}>
                  {pcLanAddresses.map((ip) => `http://${ip}:8000`).join(' / ')}
                </span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2.5">
              <button type="button" onClick={handleSaveServerUrl} className="dt-btn-primary px-4 py-2 text-xs">
                保存地址
              </button>
              <button type="button" disabled={testingLan} onClick={() => void handleTestLan()} className="dt-btn-secondary px-3.5 py-2 text-xs">
                {testingLan ? '测试中...' : '测试电脑连接'}
              </button>
              {lanTestMsg && (
                <span
                  className="text-xs font-semibold"
                  style={{ color: lanTestMsg.ok ? 'var(--success)' : 'var(--danger)' }}
                >
                  {lanTestMsg.text}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Theme Picker */}
      <div className="dt-panel p-5 space-y-4">
        <div className="flex items-center gap-2 font-bold dt-heading">
          <Palette className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          界面主题皮肤
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {THEMES.map((t) => {
            const active = theme === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className="text-left p-3.5 cursor-pointer transition space-y-2"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  border: active ? '2.5px solid var(--accent)' : '2px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                  boxShadow: active ? 'var(--shadow-btn)' : 'none',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-sm dt-heading">{t.name}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="w-3.5 h-3.5 rounded-full border border-black/40" style={{ backgroundColor: t.swatchBg }} />
                    <span className="w-3.5 h-3.5 rounded-full border border-black/40" style={{ backgroundColor: t.swatchBorder }} />
                    <span className="w-3.5 h-3.5 rounded-full border border-black/40" style={{ backgroundColor: t.swatchAccent }} />
                  </div>
                </div>
                <div className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {t.desc}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* Font Picker */}
      <div className="dt-panel p-5 space-y-4">
        <div className="flex items-center gap-2 font-bold dt-heading">
          <Type className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          字体排版风格
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          {FONTS.map((f) => {
            const active = font === f.id
            const previewFamily =
              f.id === 'manga-serif'
                ? '"KaiTi","STKaiti",serif'
                : f.id === 'classic-serif'
                ? '"Songti SC","SimSun",serif'
                : f.id === 'geek-mono'
                ? '"Cascadia Code",Consolas,monospace'
                : '"Microsoft YaHei UI",sans-serif'
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFont(f.id)}
                className="text-left p-3.5 cursor-pointer transition space-y-1"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  border: active ? '2.5px solid var(--accent)' : '2px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                  boxShadow: active ? 'var(--shadow-btn)' : 'none',
                }}
              >
                <div className="font-bold text-sm">{f.name}</div>
                <div className="text-base font-bold" style={{ fontFamily: previewFamily }}>
                  {f.sample}
                </div>
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {f.desc}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* Companion Picker */}
      <div className="dt-panel p-5 space-y-4">
        <div className="flex items-center gap-2 font-bold dt-heading">
          <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          右侧伴学角色
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          {COMPANIONS.map((c) => {
            const active = companion === c.id
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCompanion(c.id)}
                className="text-left p-3.5 cursor-pointer transition space-y-1"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--bg-surface)',
                  border: active ? '2.5px solid var(--accent)' : '2px solid var(--border-color)',
                  borderRadius: 'var(--radius-btn)',
                  boxShadow: active ? 'var(--shadow-btn)' : 'none',
                }}
              >
                <div className="font-bold text-sm">{c.name}</div>
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {c.desc}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* AI Connectivity, Usage Details & Self-Service Key Configuration */}
      <div className="dt-panel p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-bold dt-heading">DeepSeek 模型服务</h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              支持在此直接填写并保存自己的 DeepSeek API Key（仅存本地 SQLite，绝不回传明文，保存后立即生效）
            </p>
          </div>
          <span
            className="px-2.5 py-1 text-xs font-bold shrink-0"
            style={{
              backgroundColor: settings.ai.configured ? 'var(--success-soft)' : 'var(--warn-soft)',
              color: settings.ai.configured ? 'var(--success)' : 'var(--warn)',
              border: '1.5px solid var(--border-color)',
              borderRadius: 'var(--radius-btn)',
            }}
          >
            {settings.ai.configured
              ? settings.ai.hasCustomKey
                ? '已配置密钥（自定义）'
                : '已配置密钥（.env）'
              : '未配置密钥'}
          </span>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 text-sm">
          <label className="space-y-1 sm:col-span-2">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              DeepSeek API Key（留空表示保持原有密钥不变）
            </span>
            <div className="relative flex items-center">
              <input
                type={showDeepSeekKey ? 'text' : 'password'}
                value={deepSeekKeyInput}
                onChange={(e) => setDeepSeekKeyInput(e.target.value)}
                autoComplete="off"
                placeholder={
                  settings.ai.configured
                    ? '已保存密钥，如需更换请重新输入 (sk-...)'
                    : '输入你的 DeepSeek API Key (sk-...)'
                }
                className="dt-input w-full pl-3 pr-10 py-2 text-sm font-mono"
              />
              <button
                type="button"
                onClick={() => setShowDeepSeekKey((v) => !v)}
                className="absolute right-2.5 p-1 cursor-pointer opacity-70 hover:opacity-100"
                style={{ color: 'var(--text-secondary)' }}
                title={showDeepSeekKey ? '隐藏密钥' : '显示密钥'}
              >
                {showDeepSeekKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>接口地址（兼容 OpenAI 协议）</span>
            <input
              type="text"
              value={settings.ai.baseUrl}
              onChange={(e) => {
                const value = e.target.value
                setSettings({ ...settings, ai: { ...settings.ai, baseUrl: value } })
                writeSettingsDraft({ dsBaseUrl: value })
              }}
              className="dt-input w-full px-3 py-2 text-xs font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>常规模型（导入 / 判分 / 追问）</span>
            <input
              type="text"
              value={settings.ai.chatModel}
              onChange={(e) => {
                const value = e.target.value
                setSettings({ ...settings, ai: { ...settings.ai, chatModel: value } })
                writeSettingsDraft({ dsChatModel: value })
              }}
              className="dt-input w-full px-3 py-2 text-xs font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>深度推理模型（Reasoner）</span>
            <input
              type="text"
              value={settings.ai.reasonerModel}
              onChange={(e) => {
                const value = e.target.value
                setSettings({ ...settings, ai: { ...settings.ai, reasonerModel: value } })
                writeSettingsDraft({ dsReasonerModel: value })
              }}
              className="dt-input w-full px-3 py-2 text-xs font-mono"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={savingDs}
            onClick={handleSaveDeepSeek}
            className="dt-btn-primary px-4 py-2 text-sm disabled:opacity-50"
          >
            {savingDs ? '保存中...' : '保存 DeepSeek 配置'}
          </button>
          <button
            type="button"
            disabled={testing}
            onClick={handleTestAi}
            className="dt-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-sm disabled:opacity-50"
          >
            <Activity className="w-4 h-4" />
            {testing ? '测试中...' : '测试 API 连通性'}
          </button>
          <button
            type="button"
            onClick={() => void handleToggleUsage()}
            className="dt-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-sm"
          >
            <Receipt className="w-4 h-4" />
            {usageOpen ? '收起用量与余额详情' : '查看用量与余额详情'}
          </button>
          {settings.ai.hasCustomKey && (
            <button
              type="button"
              disabled={savingDs}
              onClick={handleClearDeepSeekKey}
              className="dt-btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-sm disabled:opacity-50"
              style={{ color: 'var(--danger)' }}
            >
              <Trash2 className="w-4 h-4" />
              清除已保存密钥
            </button>
          )}
          {dsSavedMsg && <span className="text-sm font-medium" style={{ color: 'var(--success)' }}>{dsSavedMsg}</span>}
          {dsError && <span className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{dsError}</span>}
          {testResult && (
            <div
              className="inline-flex items-center gap-1.5 text-sm font-medium"
              style={{ color: testResult.connected ? 'var(--success)' : 'var(--danger)' }}
            >
              {testResult.connected ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
              <span>{testResult.message}</span>
            </div>
          )}
        </div>

        {/* Expandable DeepSeek Balance & Local Usage Details */}
        {usageOpen && (
          <div className="dt-panel-alt p-4 space-y-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="font-bold text-sm">账户实时余额与本机调用明细</div>
                <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  费用为按 DeepSeek 公开单价估算，实际扣费以 DeepSeek 官网账单为准
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={loadingUsage}
                  onClick={() => void loadUsageAndBalance()}
                  className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingUsage ? 'animate-spin' : ''}`} />
                  刷新
                </button>
                <a
                  href="https://platform.deepseek.com/usage"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                >
                  官网用量明细
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href="https://platform.deepseek.com/api_keys"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="dt-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                >
                  API Key 管理
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>

            {usageError && (
              <div className="text-xs font-medium" style={{ color: 'var(--danger)' }}>
                {usageError}
              </div>
            )}

            {/* Balance row */}
            <div
              className="p-3 flex flex-wrap items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1.5px solid var(--border-color)',
                borderRadius: 'var(--radius-btn)',
              }}
            >
              {loadingUsage && !balanceInfo ? (
                <span className="text-xs opacity-70">正在查询 DeepSeek 余额...</span>
              ) : balanceInfo?.ok ? (
                <>
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>当前余额</span>
                    <span className="text-xl font-extrabold font-mono" style={{ color: 'var(--accent)' }}>
                      {balanceInfo.currency === 'CNY' ? '¥' : `${balanceInfo.currency} `}
                      {balanceInfo.totalBalance}
                    </span>
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    充值：{balanceInfo.toppedUpBalance} · 赠送：{balanceInfo.grantedBalance}
                  </div>
                </>
              ) : (
                <span className="text-xs" style={{ color: 'var(--warn)' }}>
                  {balanceInfo?.message ?? '暂无余额数据'}
                </span>
              )}
            </div>

            {/* 4 Summary Cards */}
            {usageSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-2.5" style={{ backgroundColor: 'var(--bg-surface)', border: '1.5px solid var(--border-color)', borderRadius: 'var(--radius-btn)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>本机累计调用</div>
                  <div className="text-lg font-extrabold font-mono mt-0.5">{usageSummary.totalCalls} 次</div>
                </div>
                <div className="p-2.5" style={{ backgroundColor: 'var(--bg-surface)', border: '1.5px solid var(--border-color)', borderRadius: 'var(--radius-btn)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>输入 Tokens</div>
                  <div className="text-lg font-extrabold font-mono mt-0.5">{usageSummary.totalPromptTokens.toLocaleString()}</div>
                  <div className="text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                    缓存命中 {usageSummary.totalCacheHitTokens.toLocaleString()}
                  </div>
                </div>
                <div className="p-2.5" style={{ backgroundColor: 'var(--bg-surface)', border: '1.5px solid var(--border-color)', borderRadius: 'var(--radius-btn)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>输出 Tokens</div>
                  <div className="text-lg font-extrabold font-mono mt-0.5">{usageSummary.totalCompletionTokens.toLocaleString()}</div>
                </div>
                <div className="p-2.5" style={{ backgroundColor: 'var(--bg-surface)', border: '1.5px solid var(--border-color)', borderRadius: 'var(--radius-btn)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>本机估算费用</div>
                  <div className="text-lg font-extrabold font-mono mt-0.5" style={{ color: 'var(--accent)' }}>
                    ¥{usageSummary.estimatedTotalCostCny.toFixed(4)}
                  </div>
                </div>
              </div>
            )}

            {/* Recent call log table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold" style={{ color: 'var(--text-secondary)' }}>
                  最近调用记录（最多保留 100 条）
                </span>
                {usageSummary && usageSummary.recentLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClearUsageLogs()}
                    className="text-xs underline cursor-pointer"
                    style={{ color: 'var(--danger)' }}
                  >
                    清空本地记录
                  </button>
                )}
              </div>

              {usageSummary && usageSummary.recentLogs.length > 0 ? (
                <div
                  className="max-h-64 overflow-y-auto overflow-x-auto"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: '1.5px solid var(--border-color)',
                    borderRadius: 'var(--radius-btn)',
                  }}
                >
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0" style={{ backgroundColor: 'var(--bg-surface-alt)', borderBottom: '1px solid var(--border-color)' }}>
                      <tr>
                        <th className="px-2.5 py-1.5 font-semibold whitespace-nowrap">时间</th>
                        <th className="px-2.5 py-1.5 font-semibold whitespace-nowrap">场景</th>
                        <th className="px-2.5 py-1.5 font-semibold whitespace-nowrap">模型</th>
                        <th className="px-2.5 py-1.5 font-semibold text-right whitespace-nowrap">输入/输出</th>
                        <th className="px-2.5 py-1.5 font-semibold text-right whitespace-nowrap">估算</th>
                        <th className="px-2.5 py-1.5 font-semibold text-center whitespace-nowrap">状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      {usageSummary.recentLogs.map((log) => (
                        <tr key={log.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                          <td className="px-2.5 py-1.5 font-mono whitespace-nowrap" style={{ color: 'var(--text-secondary)' }}>
                            {new Date(log.timestamp).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          </td>
                          <td className="px-2.5 py-1.5 whitespace-nowrap">{log.scene}</td>
                          <td className="px-2.5 py-1.5 font-mono whitespace-nowrap">{log.model}</td>
                          <td className="px-2.5 py-1.5 font-mono text-right whitespace-nowrap">
                            {log.promptTokens} / {log.completionTokens}
                          </td>
                          <td className="px-2.5 py-1.5 font-mono text-right whitespace-nowrap">
                            ¥{log.estimatedCostCny.toFixed(4)}
                          </td>
                          <td className="px-2.5 py-1.5 text-center whitespace-nowrap">
                            {log.success ? (
                              <span style={{ color: 'var(--success)' }}>成功</span>
                            ) : (
                              <span title={log.note ?? undefined} style={{ color: 'var(--danger)' }}>失败</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div
                  className="p-4 text-center text-xs"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-secondary)',
                    border: '1.5px dashed var(--border-color)',
                    borderRadius: 'var(--radius-btn)',
                  }}
                >
                  暂无本机调用记录；后续每次智能导入、判分、追问或测试连通性都会自动记录在这里。
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Preferences */}
      <div className="dt-panel p-5 space-y-4">
        <h2 className="font-bold dt-heading">学习偏好</h2>
        <div className="grid sm:grid-cols-2 gap-4 text-sm">
          <label className="space-y-1">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>默认每日新卡上限</span>
            <input
              type="number"
              min={1}
              max={200}
              value={dailyNewLimitInput}
              onChange={(e) => {
                const value = e.target.value
                setDailyNewLimitInput(value)
                writeSettingsDraft({ dailyNewLimit: value })
              }}
              className="dt-input w-full px-3 py-2"
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>FSRS 目标记忆留存率 (0.7~0.99)</span>
            <input
              type="number"
              step={0.01}
              min={0.7}
              max={0.99}
              value={targetRetentionInput}
              onChange={(e) => {
                const value = e.target.value
                setTargetRetentionInput(value)
                writeSettingsDraft({ targetRetention: value })
              }}
              className="dt-input w-full px-3 py-2"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={handleSave} className="dt-btn-primary px-4 py-2 text-sm">
            保存偏好
          </button>
          <a
            href="#/plan"
            onClick={(e) => {
              e.preventDefault()
              navigate('/plan')
            }}
            className="dt-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-sm"
          >
            <CalendarDays className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            配置自定义学习计划与日程
          </a>
          {savedMsg && <span className="text-sm font-medium" style={{ color: 'var(--success)' }}>{savedMsg}</span>}
          {saveError && <span className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{saveError}</span>}
        </div>
      </div>

      {/* Backup Export */}
      <div className="dt-panel p-5 space-y-3">
        <h2 className="font-bold dt-heading">数据备份导出</h2>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void triggerBackupDownload('json')}
            className="dt-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-sm"
          >
            <Download className="w-4 h-4" />
            导出 JSON 备份
          </button>
          <button
            type="button"
            onClick={() => void triggerBackupDownload('markdown')}
            className="dt-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-sm"
          >
            <Download className="w-4 h-4" />
            导出 Markdown 笔记
          </button>
        </div>
      </div>

      {/* About Us */}
      <div className="dt-panel p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Info className="w-4 h-4" style={{ color: 'var(--accent)' }} />
          <h2 className="font-bold dt-heading">关于我们</h2>
        </div>

        <div className="flex items-center gap-3.5">
          <img
            src="/logo.png"
            alt="D老师学习助手"
            className="w-12 h-12 rounded-full object-cover shrink-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: 'var(--border-width) solid var(--border-color)',
            }}
            draggable={false}
          />
          <div className="min-w-0">
            <div className="font-extrabold text-base dt-heading">D老师学习助手</div>
            <div className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
              作者：<b style={{ color: 'var(--text-primary)' }}>LaoWu</b> · v1.1
            </div>
          </div>
        </div>

        <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          一款本地优先的个人智能记忆与主动学习助手，支持电脑端与安卓端离线独立运行或局域网同步，打通「自由复习 → 主动抽查 → 错题巩固」完整学习闭环。
        </p>

        <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
          <div className="dt-panel-alt p-3 space-y-1">
            <div className="font-bold" style={{ color: 'var(--text-primary)' }}>FSRS v5 遗忘曲线</div>
            <div className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              覆盖英语单词、Java / C# 八股、算法与自定义学科，按记忆稳定性精准调度。
            </div>
          </div>
          <div className="dt-panel-alt p-3 space-y-1">
            <div className="font-bold" style={{ color: 'var(--text-primary)' }}>自由复习 + 深度抽查</div>
            <div className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              支持翻卡与遮罩速览零压力复习，DeepSeek 语义判分与流式追问检验真掌握。
            </div>
          </div>
          <div className="dt-panel-alt p-3 space-y-1">
            <div className="font-bold" style={{ color: 'var(--text-primary)' }}>D老师助教 Agent</div>
            <div className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              自主查阅学情与错题记录，一句话诊断薄弱点并一键生成定向练习。
            </div>
          </div>
          <div className="dt-panel-alt p-3 space-y-1">
            <div className="font-bold" style={{ color: 'var(--text-primary)' }}>全屏专注与多端同步</div>
            <div className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              内置番茄专注全屏沉浸模式、多套主题皮肤，本地存储并支持一键备份导出。
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
