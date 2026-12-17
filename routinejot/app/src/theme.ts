import type { ThemeName } from './types'
import { themeById } from './themes'

export function applyTheme(theme: ThemeName) {
  const spec = themeById(theme) ?? themeById('light')
  const id = spec?.id ?? 'light'
  document.documentElement.dataset.theme = id
  // The first paint uses a paper splash color on the body. Clear it so night themes can take the page.
  document.body.style.background = ''
  document.body.style.color = ''
  try {
    localStorage.setItem('routinejot-theme', id)
  } catch {
    /* private mode */
  }
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta && spec) meta.setAttribute('content', spec.themeColor)
}
