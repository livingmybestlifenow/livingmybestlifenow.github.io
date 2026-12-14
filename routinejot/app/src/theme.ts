import type { ThemeName } from './types'
import { themeById } from './themes'

export function applyTheme(theme: ThemeName) {
  const spec = themeById(theme) ?? themeById('light')
  const id = spec?.id ?? 'light'
  document.documentElement.dataset.theme = id
  try {
    localStorage.setItem('routinejot-theme', id)
  } catch {
    /* private mode */
  }
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta && spec) meta.setAttribute('content', spec.themeColor)
}
