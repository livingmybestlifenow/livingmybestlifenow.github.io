import { describe, expect, it } from 'vitest'
import { zipStore } from '../zip'
import { docxBlocks, odtToPlain, readDocument, rtfToText } from './office'
import { buildDrafts, capFlags, intentionRewrite, parsePlain, statementKey } from './text'
import { FREE_STATEMENTS_PER_AREA } from '../tiers'

const areas = [
  { id: 'health', name: 'Health' },
  { id: 'mind', name: 'Mind' },
]

describe('document import', () => {
  it('splits headings, bullets, and short fragments', () => {
    const blocks = parsePlain(`Health:\n\n- I am strong and steady\n- ok\n\nI will walk each morning\n`)
    const drafts = buildDrafts(blocks, areas, 'mind', true)
    expect(drafts.map((row) => row.text)).toEqual([
      'It is my intention to be strong and steady.',
      'It is my intention to walk each morning.',
    ])
    expect(drafts[0].areaKey).toBe('id:health')
    expect(drafts[0].source).toBe('I am strong and steady')
  })

  it('rewrites only the opening of an affirmation', () => {
    expect(intentionRewrite('I am a calm friend.')).toBe('It is my intention to be a calm friend.')
    expect(intentionRewrite("I'm going to rest tonight")).toBe('It is my intention to rest tonight.')
    expect(intentionRewrite('I have a quiet home')).toBe('It is my intention to have a quiet home.')
    expect(intentionRewrite('It is my intention to rest.')).toBeNull()
    expect(intentionRewrite('Today I am grateful')).toBeNull()
  })

  it('marks duplicates and the free cap', () => {
    const blocks = parsePlain('I am grateful today\n\nI am grateful today\n\nI will drink water daily\n\nI have enough time\n\nI will sleep well')
    const drafts = buildDrafts(blocks, areas, 'health', false)
    expect(drafts[1].duplicate).toBe('Repeated in this document')
    const blocked = capFlags(
      drafts.map((row) => row.areaKey),
      drafts.map((row) => row.include),
      new Map([['id:health', 1]]),
      false,
      FREE_STATEMENT_LIMIT(),
    )
    expect(blocked.filter(Boolean).length).toBeGreaterThan(0)
    expect(statementKey('I am grateful today.')).toBe('i am grateful today')
  })

  it('reads a docx, an odt, and an rtf on this machine', async () => {
    const xml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Health</w:t></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>I am strong and steady</w:t></w:r></w:p>
    </w:body></w:document>`
    expect(docxBlocks(xml)[0]).toEqual({ kind: 'heading', text: 'Health' })
    const stored = zipStore([{ name: 'word/document.xml', data: new TextEncoder().encode(xml) }])
    const fromZip = await readDocument('notes.docx', stored)
    expect(fromZip[1].text).toBe('I am strong and steady')
    const odt = odtToPlain('<text:h>Mind</text:h><text:list><text:list-item><text:p>I will learn one thing</text:p></text:list-item></text:list>')
    expect(parsePlain(odt).map((block) => block.kind)).toEqual(['heading', 'statement'])
    expect(parsePlain(rtfToText('{\\rtf1 Health:\\par I will walk each morning\\par}')).some((block) => block.text.includes('walk'))).toBe(true)
    await expect(readDocument('old.doc', new Uint8Array([1, 2, 3]))).rejects.toThrow(/Save as \.docx/)
  })
})

function FREE_STATEMENT_LIMIT(): number {
  return FREE_STATEMENTS_PER_AREA
}
