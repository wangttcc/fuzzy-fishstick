import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

export type ThemeId = 'manga-ink' | 'ink-wash' | 'watercolor' | 'retro-pixel' | 'midnight-ocean'
export type FontId = 'manga-serif' | 'modern-sans' | 'classic-serif' | 'geek-mono'
export type CompanionMode = 'whale-girl' | 'ink-whale' | 'none'

export interface ThemeMeta {
  id: ThemeId
  name: string
  enName: string
  desc: string
  swatchBg: string
  swatchSurface: string
  swatchBorder: string
  swatchAccent: string
}

export interface FontMeta {
  id: FontId
  name: string
  desc: string
  sample: string
}

export interface CompanionMeta {
  id: CompanionMode
  name: string
  desc: string
}

export const THEMES: ThemeMeta[] = [
  {
    id: 'manga-ink',
    name: '日式漫画笔墨风',
    enName: 'Manga Ink',
    desc: '原稿纸米白 · 纯墨黑分格 · 硬偏移阴影 · 网点纸纹理',
    swatchBg: '#F9F8F4',
    swatchSurface: '#FFFFFF',
    swatchBorder: '#181818',
    swatchAccent: '#3B82A6',
  },
  {
    id: 'ink-wash',
    name: '国风新水墨潮风',
    enName: 'Ink Wash',
    desc: '宣纸暖色 · 靛青墨韵 · 朱砂印章点睛',
    swatchBg: '#F6F2E9',
    swatchSurface: '#FFFDF8',
    swatchBorder: '#1F2933',
    swatchAccent: '#B83B2A',
  },
  {
    id: 'watercolor',
    name: '治愈系水彩绘本风',
    enName: 'Watercolor',
    desc: '柔和圆角 · 海蓝水彩 · 珊瑚暖桃轻盈投影',
    swatchBg: '#FCF8F1',
    swatchSurface: '#FFFFFF',
    swatchBorder: '#B9CBD4',
    swatchAccent: '#5C9EAD',
  },
  {
    id: 'retro-pixel',
    name: '复古像素游戏风',
    enName: 'Retro Pixel',
    desc: 'RPG 羊皮卷 · 阶梯硬边 · 冒险闯关感',
    swatchBg: '#2A3B59',
    swatchSurface: '#F6E9C8',
    swatchBorder: '#111827',
    swatchAccent: '#D97706',
  },
  {
    id: 'midnight-ocean',
    name: '深海极客暗黑风',
    enName: 'Midnight Ocean',
    desc: '护眼深海暗底 · 冰蓝微光 · 高对比专注',
    swatchBg: '#0B1220',
    swatchSurface: '#131E31',
    swatchBorder: '#334155',
    swatchAccent: '#38BDF8',
  },
]

export const FONTS: FontMeta[] = [
  {
    id: 'manga-serif',
    name: '漫画手写楷体',
    desc: '标题楷体笔锋 · 正文清晰无衬线',
    sample: '今日刷题 · Study',
  },
  {
    id: 'modern-sans',
    name: '现代无衬线',
    desc: '干净利落 · 长时间阅读不疲劳',
    sample: '今日刷题 · Study',
  },
  {
    id: 'classic-serif',
    name: '典雅书卷宋体',
    desc: '传统印刷质感 · 适合八股背诵',
    sample: '今日刷题 · Study',
  },
  {
    id: 'geek-mono',
    name: '极客等宽字体',
    desc: '标题与数字等宽 · 刷算法更有氛围',
    sample: 'O(n log n) · 25:00',
  },
]

export const COMPANIONS: CompanionMeta[] = [
  { id: 'whale-girl', name: '鲸鱼娘', desc: '日漫立绘 · 4 态表情联动与集中线特效' },
  { id: 'ink-whale', name: 'Q版小鲸鱼', desc: 'Q 版萌系立绘 · 4 态表情联动与集中线特效' },
  { id: 'none', name: '极简纯净', desc: '隐藏立绘 · 仅保留番茄钟与今日目标' },
]

interface ThemeContextValue {
  theme: ThemeId
  font: FontId
  companion: CompanionMode
  panelOpen: boolean
  setTheme: (t: ThemeId) => void
  setFont: (f: FontId) => void
  setCompanion: (c: CompanionMode) => void
  setPanelOpen: (open: boolean) => void
  togglePanel: () => void
  cycleFont: () => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function readStorage<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const val = localStorage.getItem(key) as T | null
    if (val && allowed.includes(val)) return val
  } catch {
    // ignore
  }
  return fallback
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(() =>
    readStorage('dteacher_theme', THEMES.map((t) => t.id), 'manga-ink')
  )
  const [font, setFontState] = useState<FontId>(() =>
    readStorage('dteacher_font', FONTS.map((f) => f.id), 'manga-serif')
  )
  const [companion, setCompanionState] = useState<CompanionMode>(() =>
    readStorage('dteacher_companion', COMPANIONS.map((c) => c.id), 'whale-girl')
  )
  const [panelOpen, setPanelOpenState] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('dteacher_panel_open')
      return saved === null ? true : saved === 'true'
    } catch {
      return true
    }
  })

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    try {
      localStorage.setItem('dteacher_theme', theme)
    } catch {
      // ignore
    }
  }, [theme])

  useEffect(() => {
    document.documentElement.setAttribute('data-font', font)
    try {
      localStorage.setItem('dteacher_font', font)
    } catch {
      // ignore
    }
  }, [font])

  useEffect(() => {
    try {
      localStorage.setItem('dteacher_companion', companion)
    } catch {
      // ignore
    }
  }, [companion])

  useEffect(() => {
    try {
      localStorage.setItem('dteacher_panel_open', String(panelOpen))
    } catch {
      // ignore
    }
  }, [panelOpen])

  const setTheme = (t: ThemeId) => setThemeState(t)
  const setFont = (f: FontId) => setFontState(f)
  const setCompanion = (c: CompanionMode) => setCompanionState(c)
  const setPanelOpen = (open: boolean) => setPanelOpenState(open)
  const togglePanel = () => setPanelOpenState((v) => !v)
  const cycleFont = () => {
    const idx = FONTS.findIndex((f) => f.id === font)
    setFontState(FONTS[(idx + 1) % FONTS.length].id)
  }

  return (
    <ThemeContext.Provider
      value={{
        theme,
        font,
        companion,
        panelOpen,
        setTheme,
        setFont,
        setCompanion,
        setPanelOpen,
        togglePanel,
        cycleFont,
      }}
    >
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}
