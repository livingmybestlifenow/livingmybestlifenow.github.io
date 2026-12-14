export function beginSpake(
  role: 'desktop' | 'phone',
  code: string,
): Promise<{
  point: string
  finish(peerPoint: string): Promise<{
    confirm: string
    aes: Uint8Array
    matches(peerConfirm: string): boolean
  }>
}>
