/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { cleanSettings, effectiveTheme } from './logic'
import { canUseTheme, FREE_THEME_IDS, PRO_THEME_IDS } from './tiers'
import { THEMES, contrastRatio, onAccentColor, relativeLuminance, themeCssVars, themeIsFree } from './themes'
import { DEFAULT_SETTINGS, type ThemeName } from './types'

function luminance(hex: string): number {
  const channels = [0, 2, 4].map((index) => Number.parseInt(hex.slice(index + 1, index + 3), 16) / 255)
  const linear = channels.map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

function mixHex(foreground: string, background: string, weight: number): string {
  const channels = (hex: string) => [0, 2, 4].map((index) => Number.parseInt(hex.slice(index + 1, index + 3), 16))
  const left = channels(foreground)
  const right = channels(background)
  const mixed = left.map((value, index) => Math.round(value * weight + right[index] * (1 - weight)))
  return `#${mixed.map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

function contrast(foreground: string, background: string): number {
  const lighter = Math.max(luminance(foreground), luminance(background))
  const darker = Math.min(luminance(foreground), luminance(background))
  return (lighter + 0.05) / (darker + 0.05)
}

const TEXT_PAIRS: [keyof (typeof THEMES)[number]['tokens'], keyof (typeof THEMES)[number]['tokens']][] = [
  ['cream', 'paper'],
  ['cream', 'canvas'],
  ['cream', 'panel2'],
  ['mist', 'paper'],
  ['mist', 'canvas'],
  ['mist', 'panel2'],
  ['accentText', 'paper'],
  ['accentText', 'canvas'],
  ['ink', 'accent'],
  ['sage', 'paper'],
  ['good', 'goodBg'],
  ['bad', 'paper'],
  ['bad', 'badBg'],
]

function cssBlock(css: string, themeId: string): string {
  if (themeId === 'light') {
    const match = css.match(/:root\s*\{([^}]+)\}/)
    if (!match) throw new Error('missing paper :root block')
    return match[1]
  }
  const match = css.match(new RegExp(`:root\\[data-theme='${themeId}'\\]\\s*\\{([^}]+)\\}`))
  if (!match) throw new Error(`missing theme block ${themeId}`)
  return match[1]
}

describe('color themes', () => {
  it('gives free one theme from each family, plus paper', () => {
    expect([...FREE_THEME_IDS]).toEqual(['light', 'floral', 'bold', 'dawn'])
    expect(THEMES.filter((theme) => theme.family === 'soft' && themeIsFree(theme.id)).map((theme) => theme.id)).toEqual(['dawn'])
    for (const theme of THEMES) {
      const free = (FREE_THEME_IDS as readonly string[]).includes(theme.id)
      expect(themeIsFree(theme.id)).toBe(free)
      expect(canUseTheme(false, theme.id)).toBe(free)
      expect(canUseTheme(true, theme.id)).toBe((PRO_THEME_IDS as readonly string[]).includes(theme.id) || free)
    }
    expect(canUseTheme(true, 'nope')).toBe(false)
  })

  it('keeps text at WCAG AA contrast', () => {
    for (const theme of THEMES) {
      for (const [ink, surface] of TEXT_PAIRS) {
        const ratio = contrast(theme.tokens[ink], theme.tokens[surface])
        expect(ratio, `${theme.id} ${ink} on ${surface}`).toBeGreaterThanOrEqual(4.5)
      }
      if (theme.id !== 'light') {
        expect(contrast(theme.tokens.faint, theme.tokens.paper), `${theme.id} faint`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('puts light text on dark fills and dark text on light fills', () => {
    for (const theme of THEMES) {
      const onAccent = onAccentColor(theme.tokens)
      const { accent, paper } = theme.tokens
      expect(contrastRatio(onAccent, accent), `${theme.id} on accent`).toBeGreaterThanOrEqual(4.5)
      const darkFill = contrastRatio('#ffffff', accent) >= contrastRatio('#1a1408', accent)
      if (darkFill) {
        expect(onAccent, `${theme.id} paper or white`).toBe(contrastRatio(paper, accent) >= 4.5 ? paper : '#ffffff')
        expect(relativeLuminance(onAccent), `${theme.id} light text`).toBeGreaterThan(relativeLuminance(accent))
      } else {
        expect(relativeLuminance(onAccent), `${theme.id} dark text`).toBeLessThan(relativeLuminance(accent))
      }
      const disabled = mixHex(theme.tokens.panel2, theme.tokens.canvas, 0.55)
      expect(contrastRatio(theme.tokens.mist, disabled), `${theme.id} disabled`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(theme.tokens.cream, theme.tokens.panel2), `${theme.id} secondary`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(theme.tokens.accentText, theme.tokens.canvas), `${theme.id} selected nav`).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(theme.tokens.mist, theme.tokens.canvas), `${theme.id} nav`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('matches the stylesheet variables', () => {
    const dir = dirname(fileURLToPath(import.meta.url))
    const styles = readFileSync(join(dir, 'styles.css'), 'utf8')
    const palettes = readFileSync(join(dir, 'theme-palettes.css'), 'utf8')
    for (const theme of THEMES) {
      const css = theme.id === 'light' || theme.id === 'dark' ? styles : palettes
      const block = cssBlock(css, theme.id)
      for (const [name, value] of Object.entries(themeCssVars(theme.tokens))) {
        expect(block, `${theme.id} ${name}`).toContain(`${name}: ${value};`)
      }
    }
  })

  it('keeps a free theme when Pro is off and drops a night theme', () => {
    expect(effectiveTheme({ ...DEFAULT_SETTINGS, theme: 'floral', pro: false })).toBe('floral')
    expect(effectiveTheme({ ...DEFAULT_SETTINGS, theme: 'bold-dark', pro: false })).toBe('light')
    expect(effectiveTheme({ ...DEFAULT_SETTINGS, theme: 'dawn-dark', pro: true })).toBe('dawn-dark')
    expect(effectiveTheme({ ...DEFAULT_SETTINGS, theme: 'haze', pro: false })).toBe('light')
    const cleaned = cleanSettings({ theme: 'bold', pro: false, onboarded: true })
    expect(cleaned.theme).toBe('bold')
    expect(cleanSettings({ theme: 'not-a-theme' }).theme).toBe<ThemeName>('light')
  })
})
