const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let crc = index
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
    table[index] = crc >>> 0
  }
  return table
})()

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (let index = 0; index < data.length; index += 1) crc = CRC_TABLE[(crc ^ data[index]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function dosTime(date: Date): { time: number; day: number } {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2)
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  return { time, day }
}

export type ZipEntry = { name: string; data: Uint8Array }

export function zipStore(entries: ZipEntry[]): Uint8Array {
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0
  let centralSize = 0
  const stamp = dosTime(new Date())
  for (const entry of entries) {
    const name = new TextEncoder().encode(entry.name)
    const crc = crc32(entry.data)
    const local = new Uint8Array(30 + name.length)
    const view = new DataView(local.buffer)
    view.setUint32(0, 0x04034b50, true)
    view.setUint16(4, 20, true)
    view.setUint16(6, 0, true)
    view.setUint16(8, 0, true)
    view.setUint16(10, stamp.time, true)
    view.setUint16(12, stamp.day, true)
    view.setUint32(14, crc, true)
    view.setUint32(18, entry.data.length, true)
    view.setUint32(22, entry.data.length, true)
    view.setUint16(26, name.length, true)
    view.setUint16(28, 0, true)
    local.set(name, 30)
    localParts.push(local, entry.data)
    const central = new Uint8Array(46 + name.length)
    const centralView = new DataView(central.buffer)
    centralView.setUint32(0, 0x02014b50, true)
    centralView.setUint16(4, 20, true)
    centralView.setUint16(6, 20, true)
    centralView.setUint16(8, 0, true)
    centralView.setUint16(10, 0, true)
    centralView.setUint16(12, stamp.time, true)
    centralView.setUint16(14, stamp.day, true)
    centralView.setUint32(16, crc, true)
    centralView.setUint32(20, entry.data.length, true)
    centralView.setUint32(24, entry.data.length, true)
    centralView.setUint16(28, name.length, true)
    centralView.setUint16(30, 0, true)
    centralView.setUint16(32, 0, true)
    centralView.setUint16(34, 0, true)
    centralView.setUint16(36, 0, true)
    centralView.setUint32(38, 0, true)
    centralView.setUint32(42, offset, true)
    central.set(name, 46)
    centralParts.push(central)
    offset += local.length + entry.data.length
    centralSize += central.length
  }
  const end = new Uint8Array(22)
  const endView = new DataView(end.buffer)
  endView.setUint32(0, 0x06054b50, true)
  endView.setUint16(8, entries.length, true)
  endView.setUint16(10, entries.length, true)
  endView.setUint32(12, centralSize, true)
  endView.setUint32(16, offset, true)
  const size = offset + centralSize + end.length
  const out = new Uint8Array(size)
  let cursor = 0
  for (const part of [...localParts, ...centralParts, end]) {
    out.set(part, cursor)
    cursor += part.length
  }
  return out
}

export type ZipSlice = { name: string; method: number; data: Uint8Array }

/** Local-file headers only. Method 0 is stored bytes. Method 8 is still compressed. */
export function readZipSlices(bytes: Uint8Array): ZipSlice[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const entries: ZipSlice[] = []
  let offset = 0
  while (offset + 30 <= bytes.length) {
    const signature = view.getUint32(offset, true)
    if (signature === 0x02014b50 || signature === 0x06054b50) break
    if (signature !== 0x04034b50) throw new Error('This file could not be read. Save it as .docx or paste the text.')
    const flags = view.getUint16(offset + 6, true)
    const method = view.getUint16(offset + 8, true)
    const compressed = view.getUint32(offset + 18, true)
    const nameLength = view.getUint16(offset + 26, true)
    const extraLength = view.getUint16(offset + 28, true)
    const nameStart = offset + 30
    const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLength))
    const dataStart = nameStart + nameLength + extraLength
    if (dataStart + compressed > bytes.length) throw new Error('This file is missing part of its contents. Save it again or paste the text.')
    if (method !== 0 && method !== 8) throw new Error('This file uses a compression IntentJot cannot read. Save it as .docx or paste the text.')
    if (flags & 0x08) throw new Error('This file is missing sizes IntentJot needs. Save it again as .docx or paste the text.')
    const data = bytes.subarray(dataStart, dataStart + compressed)
    if (!name.endsWith('/')) entries.push({ name, method, data: new Uint8Array(data) })
    offset = dataStart + compressed
  }
  if (!entries.length) throw new Error('This file had no readable text.')
  return entries
}

export function unzipStore(bytes: Uint8Array): ZipEntry[] {
  let slices: ZipSlice[]
  try {
    slices = readZipSlices(bytes)
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message.includes('compression')) throw new Error('This backup uses compression IntentJot cannot read. Export a new backup from IntentJot.')
    if (message.includes('sizes')) throw new Error('This backup is missing sizes IntentJot needs.')
    if (message.includes('missing part')) throw new Error('This file is not an IntentJot backup.')
    throw new Error('This file is not an IntentJot backup.')
  }
  if (slices.some((slice) => slice.method !== 0)) {
    throw new Error('This backup uses compression IntentJot cannot read. Export a new backup from IntentJot.')
  }
  return slices.map((slice) => ({ name: slice.name, data: slice.data }))
}
