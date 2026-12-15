import { useEffect, useState } from 'react'
import { useLink } from '../link/context'
import { Button } from '../ui'

export function LinkChrome() {
  const link = useLink()
  const { view, closeDialog } = link
  useEffect(() => {
    if (view.dialog === 'none') return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeDialog()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [closeDialog, view.dialog])

  if (view.dialog === 'none') return null

  const title = view.dialog === 'code' ? 'Link to phone' : view.dialog === 'confirm' ? 'Link this computer?' : 'Link a computer'
  return (
    <div className="link-overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) link.closeDialog()
    }}>
      <div
        className="link-card page grid gap-3 p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="link-dialog-title"
        data-testid={view.dialog === 'code' ? 'link-qr-dialog' : view.dialog === 'confirm' ? 'link-confirm-dialog' : 'link-scan-dialog'}
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="link-dialog-title" className="text-2xl font-semibold tracking-tight">{title}</h2>
          <button type="button" className="min-h-12 min-w-12 rounded-2xl border border-line px-3 font-semibold text-cream" data-testid="link-close" onClick={link.closeDialog}>
            Close
          </button>
        </div>
        {view.dialog === 'code' ? <DesktopCode /> : null}
        {view.dialog === 'scan' ? <PhoneScan /> : null}
        {view.dialog === 'confirm' ? <ConfirmLink /> : null}
      </div>
    </div>
  )
}

function DesktopCode() {
  const { view, newCode, closeDialog } = useLink()
  const linked = view.phase === 'linked'
  return (
    <>
      <p className="text-sm leading-relaxed text-mist" data-testid="link-steps">
        On your phone, open RoutineJot → More → Link a computer → scan this code.
      </p>
      <p className="text-sm leading-relaxed text-mist">The plan syncs both ways while RoutineJot is open on both. The link stays until you tap Unlink.</p>
      {linked ? (
        <p className="text-sm font-semibold" data-testid="link-done-note" role="status">Linked. This computer keeps syncing until you unlink.</p>
      ) : view.qrUrl ? (
        <img src={view.qrUrl} alt="QR code to link this computer" data-testid="link-qr" className="mx-auto w-full max-w-64 bg-white p-2" />
      ) : (
        <p className="text-sm text-mist">Preparing the code…</p>
      )}
      {linked ? null : (
        <p data-testid="link-countdown" className="text-center text-sm font-semibold" role="status">{view.countdown}</p>
      )}
      {linked ? (
        <Button data-testid="link-done" onClick={closeDialog}>Done</Button>
      ) : (
        <Button data-testid="link-refresh" variant="secondary" onClick={() => void newCode()}>New code</Button>
      )}
      {linked ? null : (
        <p className="text-sm text-mist" data-testid="link-type-hint">
          Can't scan? Type this code on the phone: <span data-testid="link-code" className="mono text-lg font-semibold tracking-widest text-cream">{view.code}</span>
        </p>
      )}
      {view.error ? <p data-testid="link-error" className="text-sm text-bad" role="status">{view.error}</p> : null}
      {view.status && !linked ? <p className="text-sm text-mist" data-testid="link-dialog-status">{view.status}</p> : null}
    </>
  )
}

function PhoneScan() {
  const link = useLink()
  const { view } = link
  const [typed, setTyped] = useState('')
  return (
    <>
      {view.manual ? null : (
        <div className="link-scan-stage">
          <video
            data-testid="link-scan"
            className="w-full rounded-2xl bg-black"
            autoPlay
            playsInline
            muted
            ref={link.setVideo}
          />
          <div className="link-scan-guide" data-testid="link-scan-guide" />
        </div>
      )}
      <p className="text-sm leading-relaxed text-mist" data-testid="link-scan-note">
        {view.manual
          ? 'Type the six-character code shown under the QR code on the computer.'
          : 'Point the camera at the code on the computer. The camera stays on until a RoutineJot code is read.'}
      </p>
      {view.error ? <p data-testid="link-cam-error" className="text-sm text-bad" role="status">{view.error}</p> : null}
      {view.manual ? (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault()
            link.submitCode(typed)
          }}
        >
          <label className="grid gap-2 text-sm font-semibold text-mist">
            Code from the computer
            <input
              data-testid="link-manual"
              className="field mono text-center text-2xl tracking-widest"
              value={typed}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="characters"
              onChange={(event) => setTyped(event.target.value)}
            />
          </label>
          <Button data-testid="link-manual-go" type="submit">Use this code</Button>
        </form>
      ) : (
        <Button data-testid="link-type" variant="secondary" onClick={link.showManual}>Type the code instead</Button>
      )}
    </>
  )
}

function ConfirmLink() {
  const { view, confirmLink } = useLink()
  return (
    <>
      <p className="text-sm leading-relaxed text-mist" data-testid="link-found">Found computer code ending …{view.foundEnding}</p>
      <p className="text-sm leading-relaxed text-mist">The plan syncs both ways. If both sides save a change at the same moment, this phone keeps its copy.</p>
      <Button data-testid="link-confirm" onClick={confirmLink}>Link</Button>
    </>
  )
}
