import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard,
  Sparkles,
  Library,
  AlertTriangle,
  Settings,
  PanelRightOpen,
  Type,
  Loader2,
  PenLine,
  BookOpen,
  Minimize2,
  Play,
  Pause,
  Bot,
  Menu,
  X,
  Bell,
} from 'lucide-react'
import { App as CapApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { useTheme, THEMES, FONTS } from '../context/ThemeContext'
import { useCompanion } from '../context/CompanionContext'
import { useImportJob } from '../context/ImportJobContext'
import { useAgentChat } from '../context/AgentChatContext'
import { useOptimizeJob } from '../context/OptimizeJobContext'
import { useStudyRuntime } from '../context/StudyRuntimeContext'
import { useReminder } from '../context/ReminderContext'
import { api } from '../api/client'
import { isDesktopWebView } from '../utils/fullscreen'
import { getActiveStudySessionId, getStudyReturnTarget, setActiveStudySessionId } from '../utils/studyNav'
import { CompanionPanel } from './CompanionPanel'
import { CompanionBottomSheet, formatClock } from './CompanionBottomSheet'
import { getCompanionDisplayName, getCompanionImage } from './companionAssets'

const navItems = [
  { to: '/', label: '学习计划', icon: LayoutDashboard },
  { to: '/review', label: '自由复习', icon: BookOpen },
  { to: '/agent', label: 'D老师助教', icon: Bot },
  { to: '/import', label: '智能导入', icon: Sparkles },
  { to: '/decks', label: '知识题库', icon: Library },
  { to: '/mistakes', label: '错题本', icon: AlertTriangle },
  { to: '/settings', label: '外观与设置', icon: Settings },
]

export function Layout() {
  const location = useLocation()
  const navigate = useNavigate()
  const { theme, setTheme, font, cycleFont, companion, panelOpen, togglePanel } = useTheme()
  const {
    mood,
    secondsLeft,
    isRunning,
    todayCompleted,
    dailyGoal,
    isFullscreen,
    toggleFullscreen,
    exitFullscreen,
    startPomodoro,
    pausePomodoro,
  } = useCompanion()
  const { activeJob, cards } = useImportJob()
  const { busy: agentBusy } = useAgentChat()
  const { batchJob } = useOptimizeJob()
  const { activeSessionId, activeSession } = useStudyRuntime()
  const { unfinishedCount, overdueCount, openDrawer: openReminderDrawer } = useReminder()
  const [sheetOpen, setSheetOpen] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [launchingStudy, setLaunchingStudy] = useState(false)
  const [exitToast, setExitToast] = useState(false)

  const currentFontName = FONTS.find((f) => f.id === font)?.name ?? '字体'
  const currentAvatar = getCompanionImage(companion, mood)
  const companionName = getCompanionDisplayName(companion)

  const stateRef = useRef({
    sheetOpen,
    moreMenuOpen,
    isFullscreen,
    pathname: location.pathname,
    locationState: location.state,
  })
  stateRef.current = {
    sheetOpen,
    moreMenuOpen,
    isFullscreen,
    pathname: location.pathname,
    locationState: location.state,
  }
  const lastBackPressRef = useRef(0)

  // Browser-mode F11 & Escape shortcuts (WPF host handles F11 & Esc natively)
  useEffect(() => {
    if (isDesktopWebView()) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault()
        toggleFullscreen()
      } else if (e.key === 'Escape' && isFullscreen && !sheetOpen && !moreMenuOpen) {
        e.preventDefault()
        exitFullscreen()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [toggleFullscreen, exitFullscreen, isFullscreen, sheetOpen, moreMenuOpen])

  // Android hardware back button support (registered once with refs to prevent race)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const subPromise = CapApp.addListener('backButton', ({ canGoBack }) => {
      const cur = stateRef.current
      if (cur.moreMenuOpen) {
        setMoreMenuOpen(false)
        return
      }
      if (cur.sheetOpen) {
        setSheetOpen(false)
        return
      }
      if (cur.isFullscreen) {
        exitFullscreen()
        return
      }
      if (cur.pathname.startsWith('/study/')) {
        const sid = cur.pathname.split('/')[2]
        const target = getStudyReturnTarget(sid, cur.locationState)
        navigate(target.returnTo, { replace: true })
        return
      }
      if (cur.pathname !== '/') {
        if (canGoBack) {
          navigate(-1)
        } else {
          navigate('/', { replace: true })
        }
        return
      }
      const now = Date.now()
      if (now - lastBackPressRef.current < 2000) {
        void CapApp.exitApp()
      } else {
        lastBackPressRef.current = now
        setExitToast(true)
        window.setTimeout(() => setExitToast(false), 2000)
      }
    })
    return () => {
      void subPromise.then((h) => h.remove())
    }
  }, [navigate, exitFullscreen])

  async function handleMobileStudyTab() {
    if (location.pathname.startsWith('/study') || launchingStudy) return
    const lastId = getActiveStudySessionId()
    if (lastId) {
      navigate(`/study/${lastId}`)
      return
    }
    try {
      setLaunchingStudy(true)
      const res = await api.createSession({ mode: 'Daily' })
      setActiveStudySessionId(res.id)
      navigate(`/study/${res.id}`)
    } catch {
      try {
        const cram = await api.createSession({ mode: 'Cram', updateFsrs: false })
        setActiveStudySessionId(cram.id)
        navigate(`/study/${cram.id}`)
      } catch {
        navigate('/decks')
      }
    } finally {
      setLaunchingStudy(false)
    }
  }

  const isPlanActive = location.pathname === '/' || location.pathname.startsWith('/plan')
  const isReviewActive = location.pathname.startsWith('/review')
  const isStudyActive = location.pathname.startsWith('/study')
  const isLibraryActive =
    location.pathname.startsWith('/decks') ||
    location.pathname.startsWith('/mistakes') ||
    location.pathname.startsWith('/settings') ||
    location.pathname.startsWith('/agent') ||
    location.pathname.startsWith('/import')

  return (
    <div className="dt-app h-[100dvh] w-screen overflow-hidden flex flex-col md:flex-row relative">
      {/* Immersive Focus Floating Pill (shown only in fullscreen) */}
      {isFullscreen && (
        <div
          className="fixed top-3 right-3 z-40 dt-panel px-2.5 py-1.5 flex items-center gap-2"
          style={{ boxShadow: '2px 2px 0 var(--border-color)' }}
        >
          {isRunning && (
            <span className="w-2 h-2 rounded-full animate-pulse shrink-0" style={{ backgroundColor: 'var(--accent)' }} />
          )}
          <span className="font-mono text-xs font-extrabold tabular-nums">
            {formatClock(secondsLeft)}
          </span>
          <button
            type="button"
            onClick={isRunning ? pausePomodoro : startPomodoro}
            className="p-1 rounded cursor-pointer hover:opacity-80"
            title={isRunning ? '暂停专注' : '开始专注'}
          >
            {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={exitFullscreen}
            className="p-1 rounded cursor-pointer hover:opacity-80"
            title="退出全屏 (Esc)"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* PC Left Navigation Rail */}
      {!isFullscreen && (
      <aside className="dt-sidebar hidden md:flex w-56 shrink-0 h-full flex-col justify-between p-3.5">
        <div className="space-y-5">
          {/* Brand */}
          <NavLink to="/" className="flex items-center gap-2.5 px-1.5 py-1">
            <img
              src="/logo.png"
              alt="D老师学习助手"
              className="w-11 h-11 rounded-full object-cover shrink-0"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: 'var(--border-width) solid var(--border-color)',
                boxShadow: '2px 2px 0 var(--border-color)',
              }}
              draggable={false}
            />
            <div className="min-w-0 leading-tight">
              <div className="font-extrabold text-[15px] dt-heading truncate">D老师学习助手</div>
            </div>
          </NavLink>

          {/* Nav items */}
          <nav className="space-y-1.5">
            {navItems.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                className={({ isActive }) =>
                  `dt-nav-item flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium ${
                    isActive ? 'dt-nav-item-active' : ''
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="flex-1 truncate">{label}</span>
                {to === '/' && unfinishedCount > 0 && (
                  <span
                    className="px-1.5 py-0.5 text-[10px] font-extrabold rounded-full shrink-0"
                    style={{
                      backgroundColor: overdueCount > 0 ? 'var(--danger-soft)' : 'var(--accent-soft)',
                      color: overdueCount > 0 ? 'var(--danger)' : 'var(--accent)',
                    }}
                  >
                    {unfinishedCount}
                  </span>
                )}
                {to === '/agent' && agentBusy && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
                )}
              </NavLink>
            ))}
          </nav>

          {/* Continue active study session pill */}
          {(activeSession?.id ?? activeSessionId) && !location.pathname.startsWith('/study/') && (
            <NavLink
              to={`/study/${activeSession?.id ?? activeSessionId}`}
              className="block p-2.5 text-xs transition"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '2px solid var(--accent)',
                borderRadius: 'var(--radius-btn)',
                boxShadow: '2px 2px 0 var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <div className="flex items-center justify-between gap-1.5 font-bold">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <PenLine className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent)' }} />
                  {activeSession
                    ? `继续抽查 ${activeSession.completedCount}/${activeSession.totalCount}`
                    : '继续进行中的抽查'}
                </span>
                <span style={{ color: 'var(--accent)' }}>→</span>
              </div>
            </NavLink>
          )}

          {/* Live background batch optimize task pill */}
          {batchJob?.status === 'running' && (
            <NavLink
              to="/decks"
              className="block p-2.5 text-xs transition"
              style={{
                backgroundColor: 'var(--accent-soft)',
                border: '2px solid var(--border-color)',
                borderRadius: 'var(--radius-btn)',
                boxShadow: '2px 2px 0 var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              <div className="flex items-center gap-1.5 font-bold">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
                <span className="truncate">
                  批量优化中 {batchJob.done}/{batchJob.total}
                </span>
              </div>
            </NavLink>
          )}

          {/* Live background import task pill */}
          {(activeJob?.status === 'running' || cards.length > 0) && (
            <NavLink
              to="/import"
              className="block p-2.5 text-xs transition"
              style={{
                backgroundColor: 'var(--accent-soft)',
                border: '2px solid var(--border-color)',
                borderRadius: 'var(--radius-btn)',
                boxShadow: '2px 2px 0 var(--border-color)',
                color: 'var(--text-primary)',
              }}
            >
              {activeJob?.status === 'running' ? (
                <div className="flex items-center gap-1.5 font-bold">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
                  <span className="truncate">
                    解析中 {activeJob.completedChunks}/{activeJob.totalChunks} · {cards.length}条
                  </span>
                </div>
              ) : (
                <div className="flex items-center justify-between font-bold">
                  <span>✨ 待入库知识点</span>
                  <span>{cards.length} 条</span>
                </div>
              )}
            </NavLink>
          )}
        </div>

        {/* Bottom quick theme & font switcher */}
        <div className="space-y-3 pt-3 border-t" style={{ borderColor: 'var(--border-color)' }}>
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold opacity-75 px-1">快速切换主题</div>
            <div className="flex items-center gap-2 px-1">
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t.id)}
                  title={t.name}
                  className={`w-6 h-6 rounded-full cursor-pointer transition ${
                    theme === t.id ? 'scale-115 ring-2 ring-offset-1' : 'opacity-80 hover:opacity-100'
                  }`}
                  style={{
                    backgroundColor: t.swatchBg,
                    border: `2px solid ${t.swatchBorder}`,
                    boxShadow: `inset -5px -5px 0 ${t.swatchAccent}`,
                  }}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={openReminderDrawer}
            className="dt-btn-secondary w-full py-1.5 px-2.5 text-xs inline-flex items-center justify-center gap-1.5 relative"
            title="查看今日未学提醒与明日预告"
          >
            <Bell
              className={`w-3.5 h-3.5 ${overdueCount > 0 ? 'animate-pulse' : ''}`}
              style={{ color: overdueCount > 0 ? 'var(--danger)' : 'var(--accent)' }}
            />
            <span>日程提醒</span>
            {unfinishedCount > 0 && (
              <span
                className="px-1.5 py-0.2 text-[10px] font-extrabold rounded-full"
                style={{
                  backgroundColor: overdueCount > 0 ? 'var(--danger)' : 'var(--accent)',
                  color: '#fff',
                }}
              >
                {unfinishedCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={cycleFont}
            className="dt-btn-secondary w-full py-1.5 px-2.5 text-xs inline-flex items-center justify-center gap-1.5"
            title="点击循环切换字体"
          >
            <Type className="w-3.5 h-3.5" />
            <span className="truncate">{currentFontName}</span>
          </button>

          {!panelOpen && (
            <button
              type="button"
              onClick={togglePanel}
              className="dt-btn-primary w-full py-1.5 px-2.5 text-xs inline-flex items-center justify-center gap-1.5"
            >
              <PanelRightOpen className="w-3.5 h-3.5" />
              展开{companionName}伴学栏
            </button>
          )}
        </div>
      </aside>
      )}

      {/* Mobile Compact Top Bar (< 768px) */}
      {!isFullscreen && (
      <header
        className="md:hidden dt-mobile-bar shrink-0 pt-safe px-3.5 py-2 flex items-center justify-between gap-2"
        style={{ borderBottom: 'var(--border-width) solid var(--border-color)' }}
      >
        <NavLink to="/" className="flex items-center gap-2 min-w-0">
          <img
            src="/logo.png"
            alt="D老师学习助手"
            className="w-8 h-8 rounded-full object-cover shrink-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '2px solid var(--border-color)',
            }}
            draggable={false}
          />
          <div className="min-w-0 leading-tight">
            <div className="font-extrabold text-sm dt-heading truncate">D老师学习助手</div>
            <div className="text-[11px] truncate" style={{ color: 'var(--text-secondary)' }}>
              今日 {todayCompleted}/{dailyGoal}
            </div>
          </div>
        </NavLink>

        {/* Right controls: Reminder Bell + Companion Pill + More Menu */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={openReminderDrawer}
            className="dt-btn-secondary p-1.5 inline-flex items-center justify-center shrink-0 relative"
            aria-label="打开日程提醒中心"
            title="日程提醒中心"
          >
            <Bell
              className={`w-4 h-4 ${overdueCount > 0 ? 'animate-pulse' : ''}`}
              style={{ color: overdueCount > 0 ? 'var(--danger)' : 'var(--accent)' }}
            />
            {unfinishedCount > 0 && (
              <span
                className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 text-[9px] font-extrabold rounded-full flex items-center justify-center"
                style={{
                  backgroundColor: overdueCount > 0 ? 'var(--danger)' : 'var(--accent)',
                  color: '#fff',
                }}
              >
                {unfinishedCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="dt-btn-secondary px-2 py-1 inline-flex items-center gap-1.5 text-xs shrink-0"
            title={`点开${companionName}伴学与番茄钟抽屉`}
            aria-label={`打开${companionName}伴学与番茄钟`}
          >
            <img
              src={currentAvatar}
              alt={companionName}
              className="w-6 h-6 rounded-full object-cover object-top shrink-0"
              style={{ border: '1.5px solid var(--border-color)' }}
            />
            <span className="font-mono font-bold tabular-nums">{formatClock(secondsLeft)}</span>
            {isRunning && (
              <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: 'var(--accent)' }} />
            )}
          </button>
          <button
            type="button"
            onClick={() => setMoreMenuOpen((v) => !v)}
            className="dt-btn-secondary p-1.5 inline-flex items-center justify-center shrink-0"
            aria-label="更多功能菜单"
            title="更多功能"
          >
            {moreMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </header>
      )}

      {/* Mobile More Menu Drawer */}
      {!isFullscreen && moreMenuOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex flex-col">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setMoreMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            className="relative z-10 mt-14 mx-3 dt-panel p-3 space-y-1.5"
            role="menu"
            aria-label="更多功能"
          >
            {[
              { to: '/agent', label: 'D老师助教', icon: Bot, badge: agentBusy ? '回复中' : undefined },
              { to: '/import', label: '智能导入', icon: Sparkles, badge: activeJob?.status === 'running' ? '解析中' : undefined },
              { to: '/mistakes', label: '错题本', icon: AlertTriangle },
              { to: '/settings', label: '外观与设置', icon: Settings },
            ].map(({ to, label, icon: Icon, badge }) => (
              <NavLink
                key={to}
                to={to}
                onClick={() => setMoreMenuOpen(false)}
                className={({ isActive }) =>
                  `dt-nav-item flex items-center gap-2.5 px-3 py-2.5 text-sm font-semibold ${
                    isActive ? 'dt-nav-item-active' : ''
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" style={{ color: 'var(--accent)' }} />
                <span className="flex-1">{label}</span>
                {badge && (
                  <span className="text-[11px] font-bold" style={{ color: 'var(--accent)' }}>
                    {badge}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        </div>
      )}

      {exitToast && (
        <div
          className="md:hidden fixed bottom-20 left-1/2 -translate-x-1/2 z-50 dt-panel px-4 py-2 text-xs font-bold"
          style={{ boxShadow: '2px 2px 0 var(--border-color)' }}
        >
          再按一次返回键退出应用
        </div>
      )}

      {/* Mobile Global Async Import Progress Banner */}
      {!isFullscreen && (activeJob?.status === 'running' || cards.length > 0) && (
        <NavLink
          to="/import"
          className="md:hidden shrink-0 px-3.5 py-1.5 text-xs font-bold flex items-center justify-between gap-2"
          style={{
            backgroundColor: 'var(--accent-soft)',
            color: 'var(--text-primary)',
            borderBottom: '1.5px solid var(--border-color)',
          }}
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            {activeJob?.status === 'running' ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: 'var(--accent)' }} />
                <span className="truncate">
                  后台并发解析中 {activeJob.completedChunks}/{activeJob.totalChunks} 分片 · {cards.length}条
                </span>
              </>
            ) : (
              <span className="truncate">✅ 解析完成！待入库 {cards.length} 条知识点</span>
            )}
          </span>
          <span className="shrink-0">查看 →</span>
        </NavLink>
      )}

      {/* Center Core Study Canvas */}
      <main className={`flex-1 min-h-0 overflow-y-auto ${isFullscreen ? 'px-4 py-10 md:px-10 md:py-10' : 'px-3.5 py-4 md:px-8 md:py-6'}`}>
        <div className={`${isFullscreen ? 'max-w-3xl' : 'max-w-4xl'} mx-auto pb-4 md:pb-8`}>
          <Outlet />
        </div>
      </main>

      {/* PC Right Collapsible Companion Panel */}
      {!isFullscreen && panelOpen && (
        <div className="hidden md:block shrink-0 h-full">
          <CompanionPanel />
        </div>
      )}

      {/* Mobile Fixed Bottom 4-Tab Navigation Bar (< 768px) */}
      {!isFullscreen && (
      <nav
        className="md:hidden dt-mobile-bar shrink-0 pb-safe grid grid-cols-4 py-1.5 px-1"
        style={{ borderTop: 'var(--border-width) solid var(--border-color)' }}
      >
        <NavLink
          to="/"
          end
          className="flex flex-col items-center justify-center gap-0.5 py-1 text-[11px]"
          style={{
            color: isPlanActive ? 'var(--accent)' : 'var(--text-secondary)',
            fontWeight: isPlanActive ? 800 : 600,
          }}
        >
          <LayoutDashboard className="w-5 h-5" />
          <span>计划</span>
        </NavLink>

        <NavLink
          to="/review"
          className="flex flex-col items-center justify-center gap-0.5 py-1 text-[11px]"
          style={{
            color: isReviewActive ? 'var(--accent)' : 'var(--text-secondary)',
            fontWeight: isReviewActive ? 800 : 600,
          }}
        >
          <BookOpen className="w-5 h-5" />
          <span>复习</span>
        </NavLink>

        <button
          type="button"
          onClick={handleMobileStudyTab}
          disabled={launchingStudy}
          className="flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] cursor-pointer"
          style={{
            color: isStudyActive ? 'var(--accent)' : 'var(--text-secondary)',
            fontWeight: isStudyActive ? 800 : 600,
          }}
        >
          {launchingStudy ? <Loader2 className="w-5 h-5 animate-spin" /> : <PenLine className="w-5 h-5" />}
          <span>刷题</span>
        </button>

        <NavLink
          to="/decks"
          className="flex flex-col items-center justify-center gap-0.5 py-1 text-[11px]"
          style={{
            color: isLibraryActive ? 'var(--accent)' : 'var(--text-secondary)',
            fontWeight: isLibraryActive ? 800 : 600,
          }}
        >
          <Library className="w-5 h-5" />
          <span>题库</span>
        </NavLink>
      </nav>
      )}

      {/* Mobile Companion & Pomodoro Slide-Up Bottom Sheet */}
      <CompanionBottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} />
    </div>
  )
}
