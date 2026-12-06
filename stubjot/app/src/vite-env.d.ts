/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

interface QrMaker {
  addData(text: string): void
  make(): void
  createDataURL(cellSize: number, margin: number): string
}

interface Window {
  __stubjotInstallEvent: BeforeInstallPromptEvent | null
  stubjotDbName?: string
  qrcode?: (typeNumber: number, errorCorrectionLevel: string) => QrMaker
  jsQR?: (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null
}
