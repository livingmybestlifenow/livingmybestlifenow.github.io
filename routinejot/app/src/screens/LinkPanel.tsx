import { useEffect, useRef, useState } from 'react'
import {
  closeLinkDialog,
  confirmPhoneLink,
  desktopNow,
  getLinkView,
  openDesktopQr,
  openPhoneLink,
  refreshDesktopCode,
  subscribeLink,
  unlink,
  usePairCode,
} from '../link/session'
import { formatPairCode } from '../link/protocol'
import { Button } from '../ui'

export function useLink() {
  const [view, setView] = useState(getLinkView)
  useEffect(() => subscribeLink(() => setView(getLinkView())), [])
  return view
}

export function LinkBanner() {
  const view = useLink()
  if (!view.paired && !view.status) return null
  return (
    <section className="page grid gap-2 p-4" data-testid="link-banner">
      <h2 className="text-lg font-semibold">{view.desktop ? 'Linked to phone' : 'Linked to computer'}</h2>
      <p data-testid="link-status" role="status">
        {view.status || (view.paired ? 'Linked · syncing' : 'Unlinked')}
      </p>
      {view.paired ? (
        <Button data-testid="link-unlink" variant="secondary" onClick={() => void unlink()}>
          Unlink
        </Button>
      ) : null}
    </section>
  )
}

export function LinkSection() {
  const view = useLink()
  const desktop = view.desktop || desktopNow()
  return (
    <section className="page grid gap-3 p-4" data-testid="link-desktop">
      <h2 className="text-xl font-semibold">{desktop ? 'Link to phone' : 'Link a computer'}</h2>
      <p className="text-sm leading-relaxed text-mist">
        {desktop
          ? 'Show a code. On the phone, open RoutineJot, then More, then Link a computer, and scan it. The phone keeps the plan. This computer follows along until you unlink.'
          : 'Scan the code on the computer, or type it. Routines, tasks, notes, and the plan stay in step while both are open. Linking is included. There is no account.'}
      </p>
      <Button data-testid="link-open" onClick={() => (desktop ? void openDesktopQr() : openPhoneLink())}>
        {desktop ? 'Show QR code' : 'Link a computer'}
      </Button>
      {view.error && view.dialog === 'none' ? (
        <p role="alert" className="text-sm text-bad">
          {view.error}
        </p>
      ) : null}
    </section>
  )
}

export function LinkDialogs() {
  const view = useLink()
  return (
    <>
      {view.dialog === 'qr' ? <QrDialog /> : null}
      {view.dialog === 'scan' ? <ScanDialog /> : null}
      {view.dialog === 'confirm' ? <ConfirmDialog code={view.foundCode} /> : null}
    </>
  )
}

function useModal() {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    return () => {
      if (dialog.open) dialog.close()
    }
  }, [])
  return ref
}

function QrDialog() {
  const view = useLink()
  const ref = useModal()
  return (
    <dialog ref={ref} className="link-dialog" data-testid="link-qr-dialog" aria-label="Link to phone">
      <h2 className="text-xl font-semibold">Link to phone</h2>
      <p className="mt-2 text-sm leading-relaxed text-mist" data-testid="link-steps">
        On your phone, open RoutineJot, then More, then Link a computer, and scan this code.
      </p>
      <p className="mt-2 text-sm leading-relaxed text-mist">The phone keeps the plan. Changes made here are sent to the phone and stay here until the phone has saved them.</p>
      {view.qr ? <img data-testid="link-qr" alt="QR code to link this computer" className="mx-auto mt-4 bg-white p-2" width={280} height={280} src={view.qr} /> : null}
      <p data-testid="link-countdown" className="mt-3 text-center text-sm font-semibold" role="status">
        {view.countdown || 'Connecting…'}
      </p>
      <Button data-testid="link-refresh" className="mt-3" variant="secondary" onClick={() => refreshDesktopCode()}>
        New code
      </Button>
      <p className="mt-4 text-sm text-mist" data-testid="link-type-hint">
        Can&apos;t scan? Type this code on the phone: <span data-testid="link-code" className="font-mono text-lg font-semibold text-cream">{view.code}</span>
      </p>
      {view.error ? (
        <p data-testid="link-error" role="alert" className="mt-2 text-sm text-bad">
          {view.error}
        </p>
      ) : null}
      <Button className="mt-4" variant="secondary" onClick={() => closeLinkDialog()}>
        Cancel
      </Button>
    </dialog>
  )
}

function ScanDialog() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [manual, setManual] = useState(false)
  const [typed, setTyped] = useState('')
  const view = useLink()
  const ref = useModal()
  useEffect(() => {
    if (manual) return
    const video = videoRef.current
    if (!video) return
    let stopped = false
    let stream: MediaStream | null = null
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    let hits = 0
    let last = ''
    const Detector = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector
    const detector = typeof Detector === 'function' ? new Detector({ formats: ['qr_code'] }) : null
    void (async () => {
      const jsQR = (await import('jsqr')).default
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } })
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true })
        } catch {
          if (!stopped) setManual(true)
          return
        }
      }
      if (stopped || !video) {
        stream?.getTracks().forEach((track) => track.stop())
        return
      }
      video.srcObject = stream
      await video.play().catch(() => undefined)
      const tick = async () => {
        if (stopped) return
        if (video.readyState >= 2 && ctx && video.videoWidth > 0) {
          const width = Math.min(480, video.videoWidth)
          const height = Math.max(1, Math.round(video.videoHeight * (width / video.videoWidth)))
          canvas.width = width
          canvas.height = height
          ctx.drawImage(video, 0, 0, width, height)
          let raw = ''
          if (detector) {
            try {
              const found = await detector.detect(canvas)
              raw = found?.[0]?.rawValue || ''
            } catch {
              raw = ''
            }
          }
          if (!raw) {
            const image = ctx.getImageData(0, 0, width, height)
            raw = jsQR(image.data, width, height)?.data || ''
          }
          if (raw && raw === last) hits += 1
          else {
            last = raw
            hits = raw ? 1 : 0
          }
          if (hits >= 2 && raw) {
            stopped = true
            stream?.getTracks().forEach((track) => track.stop())
            await usePairCode(raw)
            return
          }
        }
        window.setTimeout(() => void tick(), 160)
      }
      void tick()
    })()
    return () => {
      stopped = true
      stream?.getTracks().forEach((track) => track.stop())
      if (video) video.srcObject = null
    }
  }, [manual])

  return (
    <dialog ref={ref} className="link-dialog" data-testid="link-scan-dialog" aria-label="Link a computer">
      <h2 className="text-xl font-semibold">Link a computer</h2>
      {manual ? null : (
        <div className="link-scan-stage mt-3">
          <video data-testid="link-scan" className="w-full rounded-2xl bg-black" autoPlay playsInline muted ref={videoRef} />
          <div className="link-scan-guide" data-testid="link-scan-guide" />
        </div>
      )}
      <p className="mt-2 text-sm leading-relaxed text-mist" data-testid="link-scan-note">
        Point the camera at the code on the computer. The camera stays on until a RoutineJot code is read.
      </p>
      {view.error ? (
        <p role="alert" className="mt-2 text-sm text-bad">
          {view.error}
        </p>
      ) : null}
      {manual ? (
        <form
          className="mt-3 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            void usePairCode(typed)
          }}
        >
          <label className="grid gap-2 text-sm text-mist">
            Type the code from the computer
            <input data-testid="link-manual" className="field text-center font-mono text-2xl" autoComplete="off" spellCheck={false} autoCapitalize="characters" inputMode="text" value={typed} onChange={(event) => setTyped(event.target.value)} />
          </label>
          <Button data-testid="link-manual-go" type="submit">
            Use this code
          </Button>
        </form>
      ) : (
        <Button data-testid="link-type" className="mt-3" variant="secondary" onClick={() => setManual(true)}>
          Type the code instead
        </Button>
      )}
      <Button className="mt-3" variant="secondary" onClick={() => closeLinkDialog()}>
        Cancel
      </Button>
    </dialog>
  )
}

function ConfirmDialog({ code }: { code: string }) {
  const ending = formatPairCode(code).replace('-', '').slice(-4)
  const ref = useModal()
  return (
    <dialog ref={ref} className="link-dialog" data-testid="link-confirm-dialog" aria-label="Link this computer">
      <h2 className="text-xl font-semibold">Link this computer?</h2>
      <p className="mt-2 text-sm leading-relaxed text-mist" data-testid="link-found">
        Found computer code ending …{ending}
      </p>
      <p className="mt-2 text-sm leading-relaxed text-mist">The plan stays on this phone. The computer can change it, and those changes stay on the computer until this phone has saved them.</p>
      <Button data-testid="link-confirm" className="mt-4" onClick={() => void confirmPhoneLink()}>
        Link
      </Button>
      <Button className="mt-3" variant="secondary" onClick={() => closeLinkDialog()}>
        Cancel
      </Button>
    </dialog>
  )
}
