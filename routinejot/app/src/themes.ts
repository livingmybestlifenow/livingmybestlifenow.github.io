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
  { id: 'soft', label: 'Soft', blurb: 'Lilac and mist, with dark text so it stays easy to read.' },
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
    id: 'soft',
    label: 'Soft',
    family: 'soft',
    mode: 'light',
    themeColor: '#efeaf6',
    tokens: {
      canvas: '#efeaf6',
      paper: '#fbf8ff',
      panel: '#fbf8ff',
      panel2: '#f3eef8',
      line: '#ddd4ea',
      rule: '#e6dff0',
      margin: '#b89ad4',
      cream: '#241e30',
      mist: '#514860',
      faint: '#5e546e',
      accent: '#64468c',
      accentText: '#553878',
      ink: '#fbf8ff',
      sage: '#1f684c',
      good: '#145c38',
      goodBg: '#e3f4ea',
      bad: '#8a2e40',
      badBg: '#fde8ee',
      shadow: '0 10px 28px #3a284814',
      grain: 'rgba(80, 50, 120, 0.04)',
    },
  },
  {
    id: 'soft-dark',
    label: 'Soft night',
    family: 'soft',
    mode: 'dark',
    themeColor: '#16141e',
    tokens: {
      canvas: '#16141e',
      paper: '#221e2c',
      panel: '#262232',
      panel2: '#2e2940',
      line: '#4a4460',
      rule: '#3c3650',
      margin: '#d0c0ee',
      cream: '#f6f1fb',
      mist: '#ddd0ea',
      faint: '#c4b4d8',
      accent: '#e0c8f8',
      accentText: '#ead6ff',
      ink: '#221830',
      sage: '#b8e4d0',
      good: '#dcf6e8',
      goodBg: '#1c2e28',
      bad: '#ffc8d4',
      badBg: '#3a2430',
      shadow: '0 18px 50px #00000066',
      grain: 'rgba(230, 220, 255, 0.04)',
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

/** CSS custom properties for one theme. Paper day lives on :root; every other theme overrides these. */
export function themeCssVars(tokens: ThemeTokens): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const key of Object.keys(CSS_VAR) as (keyof ThemeTokens)[]) {
    vars[CSS_VAR[key]] = tokens[key]
  }
  return vars
}
