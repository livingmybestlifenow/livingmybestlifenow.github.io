/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

declare module 'jsqr' {
  export default function jsQR(
    data: Uint8ClampedArray,
    width: number,
    height: number,
  ): { data: string } | null
}

declare module 'qrcode' {
  const QRCode: {
    toDataURL(text: string, options?: object): Promise<string>
  }
  export default QRCode
}

interface Window {
  __routinejotInstallEvent: BeforeInstallPromptEvent | null
}
