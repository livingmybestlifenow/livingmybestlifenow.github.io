import { FREE_THEME_IDS } from './tiers'
import type { ThemeName } from './types'

export type ThemeFamilyId = 'paper' | 'floral' | 'bold' | 'soft'
export type ThemeMode = 'light' | 'dark'

/** Colors the picker swatch and the theme-color meta tag share with the stylesheet. */
export type ThemeTokens = {
  canvas: string
  paper: string
  panel: string
  panel2: string
  line: string
  rule: string
  margin: string
  cream: string
  mist: string
  faint: string
  accent: string
  accentText: string
  ink: string
  sage: string
  good: string
  goodBg: string
  bad: string
  badBg: string
  shadow: string
  grain: string
}

export type ThemeSpec = {
  id: ThemeName
  label: string
  family: ThemeFamilyId
  mode: ThemeMode
  themeColor: string
  tokens: ThemeTokens
}

export type ThemeFamily = {
  id: ThemeFamilyId
  label: string
  blurb: string
}

export const THEME_FAMILIES: ThemeFamily[] = [
  { id: 'paper', label: 'Paper', blurb: 'Warm paper. This is the default.' },
  { id: 'floral', label: 'Floral', blurb: 'Rose, leaf, and warm ivory.' },
  { id: 'bold', label: 'Bold', blurb: 'A stronger palette of navy, stone, and brass.' },
  { id: 'soft', label: 'Soft', blurb: 'Gentle pastels. Dawn is included. The other soft themes are part of Pro.' },
]

const paperTokens: ThemeTokens = {
  canvas: '#f3ecdf',
  paper: '#fffaf3',
  panel: '#fffaf3',
  panel2: '#f6efe4',
  line: '#e4d5c2',
  rule: '#eadccb',
  margin: '#e7b7b0',
  cream: '#2c261f',
  mist: '#6d5e50',
  faint: '#8a7b6c',
  accent: '#8a3e24',
  accentText: '#6d3018',
  ink: '#fffaf3',
  sage: '#2f6b4f',
  good: '#1f5c28',
  goodBg: '#e7f3df',
  bad: '#8d2e22',
  badBg: '#fde8e3',
  shadow: '0 10px 28px #46371414',
  grain: 'rgba(90, 60, 30, 0.045)',
}

const darkTokens: ThemeTokens = {
  canvas: '#1c1814',
  paper: '#262019',
  panel: '#2a231c',
  panel2: '#342b23',
  line: '#4a3f34',
  rule: '#3d342b',
  margin: '#6b403c',
  cream: '#f6efe6',
  mist: '#c4b5a4',
  faint: '#9a8b7c',
  accent: '#e4b08a',
  accentText: '#f0c09a',
  ink: '#2a1c12',
  sage: '#9dbeab',
  good: '#d5ecd4',
  goodBg: '#243028',
  bad: '#ffb4a8',
  badBg: '#3a221c',
  shadow: '0 18px 50px #00000059',
  grain: 'rgba(255, 236, 214, 0.035)',
}

export const THEMES: ThemeSpec[] = [
  { id: 'light', label: 'Paper', family: 'paper', mode: 'light', themeColor: '#f4efe6', tokens: paperTokens },
  { id: 'dark', label: 'Paper night', family: 'paper', mode: 'dark', themeColor: '#1c1814', tokens: darkTokens },
  {
    id: 'floral',
    label: 'Floral',
    family: 'floral',
    mode: 'light',
    themeColor: '#f4ebe6',
    tokens: {
      canvas: '#f4ebe6',
      paper: '#fff8f4',
      panel: '#fff8f4',
      panel2: '#f7eee8',
      line: '#e3d0c8',
      rule: '#ead9d2',
      margin: '#c45b74',
      cream: '#2b1c22',
      mist: '#5c4450',
      faint: '#6a5160',
      accent: '#8e3052',
      accentText: '#7a2344',
      ink: '#fff8f4',
      sage: '#1f6848',
      good: '#145c32',
      goodBg: '#e4f3e6',
      bad: '#8a2e28',
      badBg: '#fde7e4',
      shadow: '0 10px 28px #4a243014',
      grain: 'rgba(120, 40, 60, 0.045)',
    },
  },
  {
    id: 'floral-dark',
    label: 'Floral night',
    family: 'floral',
    mode: 'dark',
    themeColor: '#1c1418',
    tokens: {
      canvas: '#1c1418',
      paper: '#2a1e24',
      panel: '#2e2228',
      panel2: '#362830',
      line: '#53404a',
      rule: '#45343e',
      margin: '#e09aab',
      cream: '#fbeff2',
      mist: '#e0c4cc',
      faint: '#c9a8b4',
      accent: '#f0a8bc',
      accentText: '#f6c0ce',
      ink: '#2a1218',
      sage: '#b7e0c8',
      good: '#d8f5e2',
      goodBg: '#1c3028',
      bad: '#ffc2b8',
      badBg: '#3d2424',
      shadow: '0 18px 50px #00000066',
      grain: 'rgba(255, 220, 230, 0.04)',
    },
  },
  {
    id: 'bold',
    label: 'Bold',
    family: 'bold',
    mode: 'light',
    themeColor: '#e7e2d8',
    tokens: {
      canvas: '#e7e2d8',
      paper: '#f6f3ec',
      panel: '#f6f3ec',
      panel2: '#ece7de',
      line: '#d2cbbd',
      rule: '#dbd4c6',
      margin: '#1c3d66',
      cream: '#1a1d21',
      mist: '#3e4652',
      faint: '#4c5562',
      accent: '#1a3f6e',
      accentText: '#14345c',
      ink: '#f6f3ec',
      sage: '#1c5c3c',
      good: '#145232',
      goodBg: '#e2f0e4',
      bad: '#8a2f22',
      badBg: '#f8e6e1',
      shadow: '0 10px 28px #1a243014',
      grain: 'rgba(30, 40, 50, 0.05)',
    },
  },
  {
    id: 'bold-dark',
    label: 'Bold night',
    family: 'bold',
    mode: 'dark',
    themeColor: '#10141a',
    tokens: {
      canvas: '#10141a',
      paper: '#1a212b',
      panel: '#1e2632',
      panel2: '#26303e',
      line: '#3d4a5c',
      rule: '#324052',
      margin: '#d4b06a',
      cream: '#f4f0e6',
      mist: '#d2cbb8',
      faint: '#b7b0a0',
      accent: '#e2c07a',
      accentText: '#f0d59a',
      ink: '#1a1408',
      sage: '#a8d8bc',
      good: '#d6f3e0',
      goodBg: '#1a2e26',
      bad: '#ffc0b0',
      badBg: '#3a261e',
      shadow: '0 18px 50px #00000073',
      grain: 'rgba(230, 220, 190, 0.04)',
    },
  },
  {
    id: 'dawn',
    label: 'Dawn',
    family: 'soft',
    mode: 'light',
    themeColor: '#f7ece8',
    tokens: {
      canvas: '#f7ece8',
      paper: '#fff7f5',
      panel: '#fff7f5',
      panel2: '#f8eeea',
      line: '#eddcd6',
      rule: '#f0e2dc',
      margin: '#e4b8b4',
      cream: '#3c2a2e',
      mist: '#6d4e56',
      faint: '#624850',
      accent: '#a45b6c',
      accentText: '#7d3d4e',
      ink: '#fff7f5',
      sage: '#245c3c',
      good: '#1f5c38',
      goodBg: '#e5f3ea',
      bad: '#8d2e3a',
      badBg: '#fde8ea',
      shadow: '0 10px 28px #3a284814',
      grain: 'rgba(120, 50, 70, 0.04)',
    },
  },
  {
    id: 'dawn-dark',
    label: 'Dawn night',
    family: 'soft',
    mode: 'dark',
    themeColor: '#24181c',
    tokens: {
      canvas: '#24181c',
      paper: '#2e2026',
      panel: '#32242a',
      panel2: '#3c2c32',
      line: '#5a4048',
      rule: '#4a343c',
      margin: '#8a5864',
      cream: '#f8e8ec',
      mist: '#e0c2ca',
      faint: '#c9aab4',
      accent: '#f0b0c0',
      accentText: '#f4c4d0',
      ink: '#2a161c',
      sage: '#b7d8c4',
      good: '#d4ecd8',
      goodBg: '#243028',
      bad: '#ffb4bc',
      badBg: '#3a2228',
      shadow: '0 18px 50px #00000066',
      grain: 'rgba(255, 220, 230, 0.04)',
    },
  },
  {
    id: 'haze',
    label: 'Haze',
    family: 'soft',
    mode: 'light',
    themeColor: '#e7eef6',
    tokens: {
      canvas: '#e7eef6',
      paper: '#f5f8fc',
      panel: '#f5f8fc',
      panel2: '#eaf0f6',
      line: '#d2dee8',
      rule: '#dae4ee',
      margin: '#b4c8dc',
      cream: '#1e2c3e',
      mist: '#3e5570',
      faint: '#3a4e66',
      accent: '#3d6294',
      accentText: '#2a4a78',
      ink: '#f5f8fc',
      sage: '#1f5c38',
      good: '#1d5a34',
      goodBg: '#e4f2e6',
      bad: '#8a3030',
      badBg: '#fde8e6',
      shadow: '0 10px 28px #24304414',
      grain: 'rgba(40, 70, 110, 0.04)',
    },
  },
  {
    id: 'haze-dark',
    label: 'Haze night',
    family: 'soft',
    mode: 'dark',
    themeColor: '#141c28',
    tokens: {
      canvas: '#141c28',
      paper: '#1c2634',
      panel: '#202a38',
      panel2: '#283244',
      line: '#3c5068',
      rule: '#324456',
      margin: '#4e6e90',
      cream: '#e6eef8',
      mist: '#c2d2e6',
      faint: '#a8bdd4',
      accent: '#b4d0f0',
      accentText: '#c8dcf4',
      ink: '#121820',
      sage: '#b7d8c4',
      good: '#d4ecd8',
      goodBg: '#1c3024',
      bad: '#ffb4b0',
      badBg: '#3a2424',
      shadow: '0 18px 50px #00000066',
      grain: 'rgba(210, 225, 245, 0.04)',
    },
  },
  {
    id: 'glaze',
    label: 'Glaze',
    family: 'soft',
    mode: 'light',
    themeColor: '#e7f3ec',
    tokens: {
      canvas: '#e7f3ec',
      paper: '#f4fbf7',
      panel: '#f4fbf7',
      panel2: '#e8f4ee',
      line: '#cfe4d8',
      rule: '#d8eadf',
      margin: '#a8d0bc',
      cream: '#1c3228',
      mist: '#3c5c4c',
      faint: '#365446',
      accent: '#3d7a5c',
      accentText: '#2a5c44',
      ink: '#f4fbf7',
      sage: '#1f5c38',
      good: '#1c5c30',
      goodBg: '#e3f3e4',
      bad: '#8a3430',
      badBg: '#fde8e6',
      shadow: '0 10px 28px #1c3a2814',
      grain: 'rgba(40, 90, 60, 0.04)',
    },
  },
  {
    id: 'glaze-dark',
    label: 'Glaze night',
    family: 'soft',
    mode: 'dark',
    themeColor: '#121e18',
    tokens: {
      canvas: '#121e18',
      paper: '#1a2820',
      panel: '#1e2c24',
      panel2: '#26342c',
      line: '#3c5648',
      rule: '#324838',
      margin: '#4e7a64',
      cream: '#e6f4ec',
      mist: '#c0d8c8',
      faint: '#a8c4b4',
      accent: '#b4e0c8',
      accentText: '#c8ead8',
      ink: '#101c16',
      sage: '#b7d8c4',
      good: '#d4ecd8',
      goodBg: '#1c3024',
      bad: '#ffb4b0',
      badBg: '#3a2422',
      shadow: '0 18px 50px #00000066',
      grain: 'rgba(210, 235, 220, 0.04)',
    },
  },
  {
    id: 'candle',
    label: 'Candle',
    family: 'soft',
    mode: 'light',
    themeColor: '#f6f0e2',
    tokens: {
      canvas: '#f6f0e2',
      paper: '#fffaf0',
      panel: '#fffaf0',
      panel2: '#f7f1e4',
      line: '#eadcbe',
      rule: '#efe4cc',
      margin: '#e0c48a',
      cream: '#3a301c',
      mist: '#6a5834',
      faint: '#5e4e30',
      accent: '#8a6230',
      accentText: '#6e4c22',
      ink: '#fffaf0',
      sage: '#245c3c',
      good: '#1f5c30',
      goodBg: '#e6f3e0',
      bad: '#8d3428',
      badBg: '#fde8e4',
      shadow: '0 10px 28px #3a301414',
      grain: 'rgba(120, 90, 30, 0.04)',
    },
  },
  {
    id: 'candle-dark',
    label: 'Candle night',
    family: 'soft',
    mode: 'dark',
    themeColor: '#221c12',
    tokens: {
      canvas: '#221c12',
      paper: '#2c2618',
      panel: '#302a1c',
      panel2: '#3a3222',
      line: '#5a4c32',
      rule: '#4a4028',
      margin: '#8a7040',
      cream: '#f6eedc',
      mist: '#e0d0b0',
      faint: '#c8b898',
      accent: '#f0d0a0',
      accentText: '#f4dcb8',
      ink: '#241c10',
      sage: '#b7d8c4',
      good: '#d8ecd4',
      goodBg: '#243024',
      bad: '#ffb8a8',
      badBg: '#3a2820',
      shadow: '0 18px 50px #00000066',
      grain: 'rgba(245, 230, 200, 0.04)',
    },
  },
  {
    id: 'pebble',
    label: 'Pebble',
    family: 'soft',
    mode: 'light',
    themeColor: '#ececee',
    tokens: {
      canvas: '#ececee',
      paper: '#f7f7f8',
      panel: '#f7f7f8',
      panel2: '#eeeef0',
      line: '#d8d8dc',
      rule: '#e0e0e4',
      margin: '#c0c0c6',
      cream: '#2a2c30',
      mist: '#4e545c',
      faint: '#484e56',
      accent: '#5c646e',
      accentText: '#3e4650',
      ink: '#f7f7f8',
      sage: '#1f5c38',
      good: '#1c5830',
      goodBg: '#e4f2e6',
      bad: '#8a3030',
      badBg: '#fde8e6',
      shadow: '0 10px 28px #24242814',
      grain: 'rgba(60, 60, 70, 0.04)',
    },
  },
  {
    id: 'pebble-dark',
    label: 'Pebble night',
    family: 'soft',
    mode: 'dark',
    themeColor: '#18191c',
    tokens: {
      canvas: '#18191c',
      paper: '#222428',
      panel: '#26282c',
      panel2: '#303236',
      line: '#484c54',
      rule: '#3c4048',
      margin: '#6a7078',
      cream: '#eeeef2',
      mist: '#c8ccd2',
      faint: '#b0b6be',
      accent: '#d0d4dc',
      accentText: '#dce0e6',
      ink: '#16181c',
      sage: '#b7d8c4',
      good: '#d4ecd8',
      goodBg: '#1e2c24',
      bad: '#ffb4b0',
      badBg: '#3a2626',
      shadow: '0 18px 50px #00000066',
      grain: 'rgba(220, 220, 230, 0.04)',
    },
  },
]

const CSS_VAR: Record<keyof ThemeTokens, string> = {
  canvas: '--canvas',
  paper: '--paper',
  panel: '--panel',
  panel2: '--panel-2',
  line: '--line',
  rule: '--rule',
  margin: '--margin',
  cream: '--cream',
  mist: '--mist',
  faint: '--faint',
  accent: '--accent',
  accentText: '--accent-text',
  ink: '--ink',
  sage: '--sage',
  good: '--good',
  goodBg: '--good-bg',
  bad: '--bad',
  badBg: '--bad-bg',
  shadow: '--shadow',
  grain: '--grain',
}

export function themeById(id: string): ThemeSpec | undefined {
  return THEMES.find((theme) => theme.id === id)
}

export function themesInFamily(family: ThemeFamilyId): ThemeSpec[] {
  return THEMES.filter((theme) => theme.family === family)
}

export function themeIsFree(id: string): boolean {
  return (FREE_THEME_IDS as readonly string[]).includes(id)
}

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(index + 1, index + 3), 16) / 255
}

export function relativeLuminance(hex: string): number {
  const linear = [0, 2, 4].map((index) => {
    const value = channel(hex, index)
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

export function contrastRatio(foreground: string, background: string): number {
  const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background))
  const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background))
  return (lighter + 0.05) / (darker + 0.05)
}

const WHITE = '#ffffff'
const NEAR_BLACK = '#1a1408'

/** Text on a filled accent control. A dark fill uses the paper color, or white when paper is too close. A light fill keeps dark text. */
export function onAccentColor(tokens: Pick<ThemeTokens, 'accent' | 'paper' | 'ink'>): string {
  const { accent, paper, ink } = tokens
  const darkFill = contrastRatio(WHITE, accent) >= contrastRatio(NEAR_BLACK, accent)
  if (darkFill) return contrastRatio(paper, accent) >= 4.5 ? paper : WHITE
  if (contrastRatio(ink, accent) >= 4.5 && relativeLuminance(ink) < relativeLuminance(accent)) return ink
  return NEAR_BLACK
}

/** CSS custom properties for one theme. Paper day lives on :root; every other theme overrides these. */
export function themeCssVars(tokens: ThemeTokens): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const key of Object.keys(CSS_VAR) as (keyof ThemeTokens)[]) {
    vars[CSS_VAR[key]] = tokens[key]
  }
  vars['--on-accent'] = onAccentColor(tokens)
  return vars
}
