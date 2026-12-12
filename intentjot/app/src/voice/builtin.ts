import { normalizePeak } from '../audio'

const F0 = 125

const VOWEL: Record<string, [number, number, number]> = {
  iy: [270, 2290, 3010],
  ih: [390, 1990, 2550],
  eh: [530, 1840, 2480],
  ae: [660, 1720, 2410],
  aa: [730, 1090, 2440],
  ah: [640, 1190, 2390],
  ao: [570, 840, 2410],
  uh: [440, 1020, 2240],
  uw: [300, 870, 2240],
  er: [490, 1350, 1690],
  ax: [500, 1500, 2500],
}

const GLIDE: Record<string, [string, string]> = {
  ay: ['aa', 'iy'],
  ey: ['eh', 'iy'],
  ow: ['ao', 'uw'],
  aw: ['ae', 'uw'],
  oy: ['ao', 'iy'],
}

const WORDS: Record<string, string> = {
  a: 'ax',
  an: 'ae n',
  and: 'ae n d',
  the: 'dh ax',
  to: 't ax',
  of: 'ax v',
  for: 'f ao r',
  with: 'w ih th',
  in: 'ih n',
  on: 'aa n',
  at: 'ae t',
  it: 'ih t',
  is: 'ih z',
  my: 'm ay',
  me: 'm iy',
  i: 'ay',
  am: 'ae m',
  be: 'b iy',
  intention: 'ih n t eh n sh ax n',
  intentions: 'ih n t eh n sh ax n z',
  notice: 'n ow t ih s',
  one: 'w ah n',
  good: 'g uh d',
  thing: 'th ih ng',
  take: 't ey k',
  short: 'sh ao r t',
  walk: 'w ao k',
  every: 'eh v r iy',
  day: 'd ey',
  today: 't ax d ey',
  family: 'f ae m ax l iy',
  health: 'hh eh l th',
  mind: 'm ay n d',
  spiritual: 's p ih r ih ch ax l',
  social: 's ow sh ax l',
  finances: 'f ay n ae n s ih z',
  money: 'm ah n iy',
  love: 'l ah v',
  rest: 'r eh s t',
  listen: 'l ih s ax n',
  feel: 'f iy l',
  grow: 'g r ow',
  help: 'hh eh l p',
  home: 'hh ow m',
  work: 'w er k',
  morning: 'm ao r n ih ng',
  peace: 'p iy s',
  calm: 'k aa m',
  kind: 'k ay n d',
}

const LETTER: Record<string, string> = {
  a: 'ae',
  b: 'b',
  c: 'k',
  d: 'd',
  e: 'eh',
  f: 'f',
  g: 'g',
  h: 'hh',
  i: 'ih',
  j: 'jh',
  k: 'k',
  l: 'l',
  m: 'm',
  n: 'n',
  o: 'aa',
  p: 'p',
  q: 'k',
  r: 'r',
  s: 's',
  t: 't',
  u: 'ah',
  v: 'v',
  w: 'w',
  x: 'k s',
  y: 'iy',
  z: 'z',
}

type Token =
  | { kind: 'vowel'; formants: [number, number, number]; glide?: [number, number, number]; dur: number }
  | { kind: 'noise'; freq: number; voiced: boolean; dur: number }
  | { kind: 'stop'; voiced: boolean }
  | { kind: 'gap' }

const NOISE: Record<string, { freq: number; voiced: boolean }> = {
  f: { freq: 1800, voiced: false },
  v: { freq: 1600, voiced: true },
  th: { freq: 2000, voiced: false },
  dh: { freq: 1700, voiced: true },
  s: { freq: 4500, voiced: false },
  z: { freq: 4200, voiced: true },
  sh: { freq: 2800, voiced: false },
  zh: { freq: 2600, voiced: true },
  hh: { freq: 1200, voiced: false },
  ch: { freq: 3200, voiced: false },
  jh: { freq: 2800, voiced: true },
}

const NASAL = new Set(['m', 'n', 'ng'])
const LIQUID = new Set(['l', 'r', 'w', 'y'])
const STOP = new Set(['p', 'b', 't', 'd', 'k', 'g'])
const VOICED_STOP = new Set(['b', 'd', 'g'])

export function phonemesFor(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z']+/g) ?? []
  const phones: string[] = []
  for (const word of words) {
    const known = WORDS[word]
    const parts = known ? known.split(' ') : letters(word)
    phones.push(...parts, 'gap')
  }
  return phones
}

function letters(word: string): string[] {
  const out: string[] = []
  const cleaned = word.replace(/[^a-z]/g, '')
  for (let index = 0; index < cleaned.length; index += 1) {
    const three = cleaned.slice(index, index + 3)
    const two = cleaned.slice(index, index + 2)
    if (three === 'igh') {
      out.push('ay')
      index += 2
      continue
    }
    if (two === 'ee' || two === 'ea') {
      out.push('iy')
      index += 1
      continue
    }
    if (two === 'oo') {
      out.push('uw')
      index += 1
      continue
    }
    if (two === 'th' || two === 'sh' || two === 'ch' || two === 'ng' || two === 'ph') {
      out.push(two === 'ph' ? 'f' : two)
      index += 1
      continue
    }
    const letter = cleaned[index]
    if (letter === 'e' && index === cleaned.length - 1 && out.length) continue
    const mapped = LETTER[letter]
    if (mapped) out.push(...mapped.split(' '))
  }
  return out.length ? out : ['ax']
}

function tokens(phones: string[]): Token[] {
  return phones.map((phone) => {
    if (phone === 'gap') return { kind: 'gap' }
    if (GLIDE[phone]) {
      const [from, to] = GLIDE[phone]
      return { kind: 'vowel', formants: VOWEL[from], glide: VOWEL[to], dur: 0.18 }
    }
    if (VOWEL[phone]) return { kind: 'vowel', formants: VOWEL[phone], dur: 0.13 }
    if (NOISE[phone]) return { kind: 'noise', ...NOISE[phone], dur: 0.09 }
    if (NASAL.has(phone)) return { kind: 'vowel', formants: [280, 1400, 2300], dur: 0.08 }
    if (LIQUID.has(phone)) return { kind: 'vowel', formants: phone === 'r' ? [490, 1350, 1690] : [400, 1200, 2400], dur: 0.08 }
    if (STOP.has(phone)) return { kind: 'stop', voiced: VOICED_STOP.has(phone) }
    return { kind: 'gap' }
  })
}

export function speak(text: string, sampleRate: number): Float32Array {
  const sequence = tokens(phonemesFor(text.trim() || 'hello'))
  const parts: Float32Array[] = []
  let seed = 7
  const noiseAt = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 0xffffffff * 2 - 1
  }
  let phase = 0
  for (const token of sequence) {
    const duration = token.kind === 'stop' ? 0.07 : token.kind === 'gap' ? 0.05 : token.dur
    const count = Math.max(1, Math.floor(sampleRate * duration))
    const out = new Float32Array(count)
    for (let index = 0; index < count; index += 1) {
      const time = index / sampleRate
      const unit = index / count
      const envelope = Math.min(1, unit / 0.08) * Math.min(1, (1 - unit) / 0.1)
      phase += F0 / sampleRate
      if (phase >= 1) phase -= 1
      const pulse = phase < 0.32 ? Math.sin((phase / 0.32) * Math.PI) : 0
      if (token.kind === 'vowel') {
        const glide = token.glide
        const f1 = glide ? token.formants[0] + (glide[0] - token.formants[0]) * unit : token.formants[0]
        const f2 = glide ? token.formants[1] + (glide[1] - token.formants[1]) * unit : token.formants[1]
        const f3 = glide ? token.formants[2] + (glide[2] - token.formants[2]) * unit : token.formants[2]
        out[index] =
          envelope *
          pulse *
          (Math.sin(2 * Math.PI * f1 * time) * 0.72 + Math.sin(2 * Math.PI * f2 * time) * 0.28 + Math.sin(2 * Math.PI * f3 * time) * 0.12)
      } else if (token.kind === 'noise') {
        const tone = Math.sin(2 * Math.PI * token.freq * time)
        const buzz = token.voiced ? 0.55 + pulse : 1
        out[index] = envelope * (tone * 0.35 + noiseAt() * 0.65) * buzz * 0.45
      } else if (token.kind === 'stop' && unit > 0.62) {
        out[index] = noiseAt() * (token.voiced ? 0.35 + pulse * 0.4 : 0.55) * envelope
      }
    }
    parts.push(out)
  }
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const joined = new Float32Array(total)
  let offset = 0
  for (const part of parts) {
    joined.set(part, offset)
    offset += part.length
  }
  return normalizePeak(joined, 0.8)
}
