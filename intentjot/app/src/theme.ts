import type { Settings } from './types'

export function applyTheme(theme: Settings['theme']) {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem('intentjot-theme', theme)
  } catch {
    /* private mode */
  }
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f0e6' : '#1c1712')
}
