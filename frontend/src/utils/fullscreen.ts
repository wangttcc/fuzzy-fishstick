export function isDesktopWebView(): boolean {
  return typeof window !== 'undefined' && Boolean((window as any).chrome?.webview?.postMessage)
}

export function setAppFullscreen(enable: boolean): void {
  if (typeof window === 'undefined') return

  const webview = (window as any).chrome?.webview
  if (webview?.postMessage) {
    try {
      webview.postMessage(JSON.stringify({ type: 'set-fullscreen', fullscreen: enable }))
    } catch {
      // ignore
    }
    return
  }

  try {
    if (enable) {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        void document.documentElement.requestFullscreen().catch(() => {})
      }
    } else if (document.fullscreenElement && document.exitFullscreen) {
      void document.exitFullscreen().catch(() => {})
    }
  } catch {
    // ignore
  }
}

export function subscribeFullscreenChange(onChange: (isFullscreen: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {}

  const handleDocChange = () => {
    onChange(Boolean(document.fullscreenElement))
  }

  const handleWebViewMessage = (event: MessageEvent) => {
    try {
      const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
      if (data && data.type === 'fullscreen-changed' && typeof data.fullscreen === 'boolean') {
        onChange(data.fullscreen)
      }
    } catch {
      // ignore
    }
  }

  document.addEventListener('fullscreenchange', handleDocChange)
  const webview = (window as any).chrome?.webview
  if (webview?.addEventListener) {
    webview.addEventListener('message', handleWebViewMessage)
  }

  return () => {
    document.removeEventListener('fullscreenchange', handleDocChange)
    if (webview?.removeEventListener) {
      webview.removeEventListener('message', handleWebViewMessage)
    }
  }
}
