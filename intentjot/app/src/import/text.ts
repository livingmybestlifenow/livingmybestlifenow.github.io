/** Lines shorter than this, after bullets are removed, are not statements. */
export const MIN_STATEMENT_CHARS = 8

export type RawBlock = { kind: 'heading' | 'statement'; text: string }

const BULLET = /^(?:[-*•·▪‣–—]|\d+[.)]|[a-z][.)]|\(\d+\)|\([a-z]\))\s+/i

export function headingKey(value: string): string {
  return value
    .trim()
    .replace(/:\s*$/, '')
    .replace(/^#+\s*/, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

export function statementKey(value: string): string {
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.!?;:]+$/g, '')
    .toLowerCase()
}

export function parsePlain(text: string): RawBlock[] {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const blocks: RawBlock[] = []
  let paragraph: string[] = []

  const flushParagraph = () => {
    if (!paragraph.length) return
    const joined = paragraph.join(' ').replace(/\s+/g, ' ').trim()
    paragraph = []
    if (!joined) return
    if (paragraphIsHeading(joined)) {
      blocks.push({ kind: 'heading', text: headingLabel(joined) })
      return
    }
    if (joined.length >= MIN_STATEMENT_CHARS) blocks.push({ kind: 'statement', text: joined })
  }

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed) {
      flushParagraph()
      continue
    }
    const markdown = /^(#{1,6})\s+(.+)$/.exec(trimmed)
    if (markdown) {
      flushParagraph()
      const label = headingLabel(markdown[2])
      if (label) blocks.push({ kind: 'heading', text: label })
      continue
    }
    const bullet = BULLET.exec(trimmed)
    if (bullet) {
      flushParagraph()
      const body = trimmed.slice(bullet[0].length).trim()
      if (body.length >= MIN_STATEMENT_CHARS) blocks.push({ kind: 'statement', text: body })
      continue
    }
    paragraph.push(trimmed)
  }
  flushParagraph()
  return blocks
}

function paragraphIsHeading(text: string): boolean {
  const bare = headingLabel(text)
  if (!bare || bare.length > 40) return false
  if (/[.!?]/.test(bare)) return false
  return /:\s*$/.test(text)
}

function headingLabel(text: string): string {
  return text
    .replace(/^#+\s*/, '')
    .replace(/:\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function promoteAreaNames(blocks: RawBlock[], areaNames: string[]): RawBlock[] {
  const known = new Set(areaNames.map(headingKey))
  return blocks.map((block) => {
    if (block.kind === 'heading') return block
    const key = headingKey(block.text)
    if (known.has(key) && block.text.trim().length <= 40) return { kind: 'heading', text: headingLabel(block.text) }
    return block
  })
}

export function intentionRewrite(text: string): string | null {
  const trimmed = text.trim()
  if (/^it is my intention to\b/i.test(trimmed)) return null
  const going = /^(?:i am|i'm)\s+going to\s+([\s\S]+)$/i.exec(trimmed)
  if (going) return finishRewrite(going[1])
  const am = /^(?:i am|i'm)\s+([\s\S]+)$/i.exec(trimmed)
  if (am) return finishRewrite(`be ${am[1]}`)
  const will = /^(?:i will|i'll)\s+([\s\S]+)$/i.exec(trimmed)
  if (will) return finishRewrite(will[1])
  const have = /^(?:i have|i've)\s+([\s\S]+)$/i.exec(trimmed)
  if (have) return finishRewrite(`have ${have[1]}`)
  return null
}

function finishRewrite(rest: string): string | null {
  const body = lowercaseFirst(rest.trim().replace(/[.!?]+\s*$/, '').replace(/\s+/g, ' '))
  if (body.length < 2) return null
  return `It is my intention to ${body}.`
}

function lowercaseFirst(value: string): string {
  const word = value.split(/\s/)[0] ?? ''
  if (word.length > 1 && word === word.toUpperCase()) return value
  return value.charAt(0).toLowerCase() + value.slice(1)
}

export type AreaChoice = { id: string; name: string }

export type ImportDraft = {
  id: string
  include: boolean
  touched: boolean
  source: string
  text: string
  areaKey: string
  fromHeading: boolean
  duplicate: string | null
}

export function areaKeyForExisting(id: string): string {
  return `id:${id}`
}

export function areaKeyForNew(name: string): string {
  return `new:${name.trim()}`
}

export function buildDrafts(blocks: RawBlock[], areas: AreaChoice[], defaultAreaId: string, rewrite: boolean): ImportDraft[] {
  const byName = new Map(areas.map((area) => [headingKey(area.name), area]))
  let areaKey = areaKeyForExisting(defaultAreaId)
  let fromHeading = false
  const drafts: ImportDraft[] = []
  const seen = new Set<string>()
  for (const block of promoteAreaNames(blocks, areas.map((area) => area.name))) {
    if (block.kind === 'heading') {
      const match = byName.get(headingKey(block.text))
      areaKey = match ? areaKeyForExisting(match.id) : areaKeyForNew(block.text)
      fromHeading = true
      continue
    }
    const source = block.text.trim()
    if (source.length < MIN_STATEMENT_CHARS || source.toLowerCase() === 'it is my intention to') continue
    const rewritten = rewrite ? intentionRewrite(source) : null
    const text = rewritten ?? source
    const key = statementKey(text)
    const sourceKey = statementKey(source)
    let duplicate: string | null = null
    if (seen.has(key) || seen.has(sourceKey)) duplicate = 'Repeated in this document'
    seen.add(key)
    seen.add(sourceKey)
    drafts.push({
      id: `row-${drafts.length}`,
      include: duplicate == null,
      touched: false,
      source,
      text,
      areaKey,
      fromHeading,
      duplicate,
    })
  }
  return drafts
}

export function markDuplicates(drafts: ImportDraft[], existingTexts: string[]): ImportDraft[] {
  const known = new Set(existingTexts.map(statementKey))
  return drafts.map((draft) => {
    if (draft.duplicate) return draft
    if (known.has(statementKey(draft.text)) || known.has(statementKey(draft.source))) {
      return { ...draft, duplicate: 'Already saved on this device', include: false }
    }
    return draft
  })
}

export function applyRewrite(drafts: ImportDraft[], rewrite: boolean): ImportDraft[] {
  return drafts.map((draft) => {
    if (draft.touched) return draft
    const rewritten = rewrite ? intentionRewrite(draft.source) : null
    return { ...draft, text: rewritten ?? draft.source }
  })
}

export type CapState = { blocked: boolean }

export function capFlags(areaKeys: string[], included: boolean[], counts: Map<string, number>, pro: boolean, limit: number): boolean[] {
  const used = new Map(counts)
  return areaKeys.map((key, index) => {
    if (!included[index]) return false
    if (pro) return false
    const count = used.get(key) ?? 0
    if (count >= limit) return true
    used.set(key, count + 1)
    return false
  })
}
