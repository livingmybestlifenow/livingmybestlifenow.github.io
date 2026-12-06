import { useEffect, useRef } from 'react'
import { reportSyncError, scanQrCode, useSync } from './sync'
import { Button } from './ui'

function useModal() {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog || dialog.open) return
    dialog.showModal()
  }, [])
  return ref
}

function bannerTitle(connected: boolean, desktop: boolean, usingDesktopDb: boolean): string {
  if (usingDesktopDb || desktop) return connected ? 'Linked to phone' : 'Phone disconnected. Open StubJot on your phone.'
  return connected ? 'Linked to desktop' : 'Desktop link'
}

export function SyncChrome() {
  const sync = useSync()
  const showBanner = sync.usingDesktopDb || sync.connected || (sync.enabled && sync.status.length > 0)
  return (
    <>
      {showBanner ? (
        <div className="sticky top-0 z-30 border-b border-amber bg-amber text-ink" data-testid="link-banner" data-link-banner="">
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-2 px-4 py-3">
            <p className="text-base font-semibold">{bannerTitle(sync.connected, sync.desktop, sync.usingDesktopDb)}</p>
            {sync.status ? (
              <p className="text-sm" data-testid="link-status" role="status">
                {sync.status}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="min-h-12 rounded-2xl bg-panel px-4 font-semibold text-cream" data-testid="unlink" onClick={sync.unlink}>
                Unlink
              </button>
              {sync.desktop || sync.usingDesktopDb ? (
                <>
                  <button type="button" className="min-h-12 rounded-2xl bg-panel px-4 font-semibold text-cream" data-testid="link-export" onClick={sync.exportCsv}>
                    Export CSV
                  </button>
                  <label className="flex min-h-12 items-center gap-2 font-semibold">
                    <input type="checkbox" data-testid="keep-copy" checked={sync.keep} onChange={(event) => sync.setKeepCopy(event.target.checked)} />
                    Keep on this computer
                  </label>
                </>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      {sync.qrUrl ? <QrDialog url={sync.qrUrl} onClose={sync.cancelDialog} /> : null}
      {sync.scanning ? <ScanDialog /> : null}
    </>
  )
}

function QrDialog({ url, onClose }: { url: string; onClose: () => void }) {
  const ref = useModal()
  return (
    <dialog ref={ref} className="w-[min(28rem,calc(100vw-2rem))]" data-testid="link-qr-dialog">
      <h2 className="text-xl font-semibold">Link a desktop</h2>
      <p className="mt-3 text-sm leading-relaxed text-mist">
        On the phone, open More, choose Link a desktop, and scan this code. Photos stay on the phone unless that phone includes them. This computer drops the copy when you unlink or leave, unless you keep it.
      </p>
      <img alt="QR code for the desktop link" className="mx-auto mt-4 w-64 max-w-full bg-white p-2" data-testid="link-qr" src={url} />
      <div className="mt-4">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </dialog>
  )
}

function ScanDialog() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const ref = useModal()
  const sync = useSync()
  const acceptRef = useRef(sync.acceptScan)
  acceptRef.current = sync.acceptScan
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const controller = new AbortController()
    scanQrCode(video, controller.signal)
      .then((text) => acceptRef.current(text))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof Error && error.message === 'canceled') return
        reportSyncError(error instanceof Error ? error.message : 'The camera could not read the code.')
      })
    return () => controller.abort()
  }, [])
  return (
    <dialog ref={ref} className="w-[min(28rem,calc(100vw-2rem))]" data-testid="link-scan-dialog">
      <h2 className="text-xl font-semibold">Scan the desktop code</h2>
      <video ref={videoRef} data-testid="link-scan" className="mt-3 w-full rounded-2xl bg-black" autoPlay playsInline muted />
      <p className="mt-2 text-sm text-mist">The camera turns off as soon as the code is read.</p>
      <div className="mt-4">
        <Button variant="secondary" onClick={sync.cancelDialog}>
          Cancel
        </Button>
      </div>
    </dialog>
  )
}

export function LinkSection() {
  const sync = useSync()
  if (!sync.enabled || sync.connected) return null
  return (
    <section className="rounded-3xl border border-line bg-panel p-4" data-testid="link-desktop">
      <h2 className="text-lg font-semibold">Link a desktop</h2>
      <p className="mt-1 text-sm leading-relaxed text-mist">
        {sync.desktop
          ? 'Show a QR code on this computer. Scan it with the phone that has the receipts. The browsers connect directly, and only while both are open. Photos stay on the phone unless that phone includes them.'
          : 'Scan the QR code on your computer. This phone keeps the receipts. Both sides update while both are open.'}
      </p>
      {sync.desktop ? null : (
        <label className="mt-3 flex min-h-12 items-center gap-3 text-sm font-semibold">
          <input
            type="checkbox"
            data-testid="include-photos"
            checked={sync.includePhotos}
            onChange={(event) => sync.setIncludePhotos(event.target.checked)}
          />
          Include receipt photos
        </label>
      )}
      {sync.desktop ? null : <p className="mt-1 text-sm text-mist">Off by default. Receipt details still sync.</p>}
      <div className="mt-3">
        <Button onClick={sync.desktop ? sync.showQr : sync.scan}>{sync.desktop ? 'Show QR code' : 'Scan QR code'}</Button>
      </div>
      {sync.error ? (
        <p className="mt-2 text-sm text-bad" data-testid="link-error" role="alert">
          {sync.error}
        </p>
      ) : null}
    </section>
  )
}
