import { parsePlain, type RawBlock } from './text'
import { readZipSlices } from '../zip'

const MAX_BYTES = 5 * 1024 * 1024

export async function readDocument(name: string, bytes: Uint8Array): Promise<RawBlock[]> {
  if (bytes.byteLength > MAX_BYTES) throw new Error('This file is over 5 MB. Paste the statements instead.')
  const lower = name.toLowerCase()
  if (lower.endsWith('.doc') || lower.endsWith('.pdf')) {
    throw new Error('Old Word .doc files and PDFs are not supported. In Word or Google Docs, use Save as .docx, or paste the text.')
  }
  if (lower.endsWith('.docx')) return docxBlocks(await xmlInZip(bytes, /^word\/document\.xml$/i))
  if (lower.endsWith('.odt')) return parsePlain(odtToPlain(await xmlInZip(bytes, /^content\.xml$/i)))
  if (lower.endsWith('.rtf')) return parsePlain(rtfToText(latin1(bytes)))
  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.text') || lower.endsWith('.markdown')) {
    return parsePlain(new TextDecoder('utf-8').decode(bytes))
  }
  throw new Error('Use a .docx, .odt, .rtf, .txt, or .md file, or paste the text.')
}

async function xmlInZip(bytes: Uint8Array, name: RegExp): Promise<string> {
  const slices = readZipSlices(bytes)
  const slice = slices.find((entry) => name.test(entry.name.replaceAll('\\', '/')))
  if (!slice) throw new Error('This file has no readable text. Save it as .docx or paste the text.')
  const xml = slice.method === 8 ? await inflateRaw(slice.data) : slice.data
  return new TextDecoder('utf-8').decode(xml)
}

export async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot open that compressed file. Paste the text instead.')
  }
  const copy = new Uint8Array(data.byteLength)
  copy.set(data)
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export function docxBlocks(xml: string): RawBlock[] {
  const paragraphs = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) ?? []
  const blocks: RawBlock[] = []
  for (const paragraph of paragraphs) {
    const text = docxText(paragraph)
    if (!text) continue
    const style = /<w:pStyle\b[^>]*w:val="([^"]+)"/.exec(paragraph)?.[1] ?? ''
    const heading = /heading/i.test(style) || /<w:outlineLvl\b/.test(paragraph)
    blocks.push(heading ? { kind: 'heading', text } : { kind: 'statement', text })
  }
  if (!blocks.length) throw new Error('No statements were found in that Word file.')
  return blocks
}

function docxText(paragraph: string): string {
  let text = ''
  const pattern = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(paragraph))) {
    if (match[1] != null) text += decodeXml(match[1])
    else text += match[0].includes('tab') ? ' ' : '\n'
  }
  return text.replace(/\s+/g, ' ').trim()
}

export function odtToPlain(xml: string): string {
  let source = xml.replace(/<office:meta>[\s\S]*?<\/office:meta>/g, '')
  source = source.replace(/<text:h\b[^>]*>([\s\S]*?)<\/text:h>/g, (_, inner: string) => `\n${plainXml(inner)}:\n`)
  source = source.replace(/<text:list-item\b[^>]*>([\s\S]*?)<\/text:list-item>/g, (_, inner: string) => `\n- ${plainXml(inner)}\n`)
  source = source.replace(/<text:p\b[^>]*>([\s\S]*?)<\/text:p>/g, (_, inner: string) => `\n${plainXml(inner)}\n`)
  return source.replace(/<[^>]+>/g, '\n')
}

function plainXml(value: string): string {
  return decodeXml(value.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function decodeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, num: string) => String.fromCodePoint(Number(num)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

export function rtfToText(rtf: string): string {
  return rtf
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\line/g, '\n')
    .replace(/\\tab/g, ' ')
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, raw: string) => {
      let code = Number(raw)
      if (code < 0) code += 65536
      return String.fromCharCode(code)
    })
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
}

function latin1(bytes: Uint8Array): string {
  let text = ''
  const size = 0x8000
  for (let index = 0; index < bytes.length; index += size) {
    text += String.fromCharCode(...bytes.subarray(index, index + size))
  }
  return text
}
