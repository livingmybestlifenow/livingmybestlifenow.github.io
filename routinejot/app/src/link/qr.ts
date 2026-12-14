type QrMaker = {
  addData(data: string): void
  make(): void
  createDataURL(cellSize?: number, margin?: number): string
}

export async function qrDataUrl(text: string): Promise<string> {
  const mod = (await import('../vendor/qrcode.js')) as { default?: (typeNumber: number, level: string) => QrMaker }
  const factory = mod.default ?? (mod as unknown as (typeNumber: number, level: string) => QrMaker)
  const code = factory(0, 'M')
  code.addData(text)
  code.make()
  return code.createDataURL(8, 2)
}

type JsQr = (data: Uint8ClampedArray, width: number, height: number) => { data?: string } | null

export async function readQrPixels(data: Uint8ClampedArray, width: number, height: number): Promise<string> {
  const mod = (await import('../vendor/jsQR.js')) as { default?: JsQr }
  const jsQR = mod.default ?? (mod as unknown as JsQr)
  const found = jsQR(data, width, height)
  return found?.data ? String(found.data) : ''
}
