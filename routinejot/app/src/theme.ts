import type { ThemeName } from './types'

const COLORS: Record<ThemeName, string> = {
  light: '#f4efe6',
  dark: '#1c1814',
}

export function applyTheme(theme: ThemeName) {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem('routinejot-theme', theme)
  } catch {
    /* private mode */
  }
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', COLORS[theme])
}
