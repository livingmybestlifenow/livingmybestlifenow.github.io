import { useEffect, useRef, useState } from 'react'
import { mixToMono, normalizePeak, trimSilenceRange } from '../audio'
import { getBlob, putBlob } from '../db'
import { formatBytes, formatWhen } from '../format'
import { pauseLabel, pauseSeconds } from '../logic'
import { useStore } from '../store'
import { ENGINE_BYTES, INTENT_PREFIX, SAMPLE_RATE, type PauseChoice, type Statement, type StatementVoice } from '../types'
import { allows } from '../tiers'
import { Button, FieldLabel, Panel, ProMark, ProPitch } from '../ui'
import { wavBlob } from '../wav'
import { ENGINE_NOTE, NEURAL_VOICES } from '../voice/catalog'
import { speak } from '../voice/builtin'
import { downloadVoice, removeVoice, storedVoices, synthesize } from '../voice/piper'

function recorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  const types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
}

export function StatementEditor({ statement, onBack }: { statement: Statement; onBack: () => void }) {
  const { saveStatement, removeStatement, settings } = useStore()
  const [text, setText] = useState(statement.text)
  const [voice, setVoice] = useState<StatementVoice>(statement.voice)
  const [pause, setPause] = useState<PauseChoice | null>(statement.pause)
  const [repeats, setRepeats] = useState<number | null>(statement.repeats)
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cached, setCached] = useState<string[]>([])
  const [showHistory, setShowHistory] = useState(false)
  const recorder = useRef<MediaRecorder | null>(null)
  const chunks = useRef<Blob[]>([])
  const stream = useRef<MediaStream | null>(null)
  const audio = useRef<HTMLAudioElement | null>(null)
  const previewUrl = useRef<string | null>(null)

  useEffect(() => {
    void storedVoices().then(setCached).catch(() => setCached([]))
    return () => {
      stream.current?.getTracks().forEach((track) => track.stop())
      if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    }
  }, [])

  useEffect(() => {
    if (!recording) return
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [recording])

  function playBlob(blob: Blob) {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
    const url = URL.createObjectURL(blob)
    previewUrl.current = url
    const player = audio.current
    if (!player) return
    player.src = url
    void player.play().catch(() => setError('Tap the player below to hear the preview.'))
  }

  async function startRecording() {
    setError(null)
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.current = media
      const mime = recorderMime()
      const rec = new MediaRecorder(media, mime ? { mimeType: mime } : undefined)
      chunks.current = []
      rec.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data)
      }
      rec.onstop = () => {
        void finishRecording(rec.mimeType)
      }
      recorder.current = rec
      rec.start()
      setSeconds(0)
      setRecording(true)
    } catch {
      setError('The microphone is blocked. Allow the mic for this site, or use a computer voice.')
    }
  }

  function stopRecording() {
    recorder.current?.stop()
    stream.current?.getTracks().forEach((track) => track.stop())
    setRecording(false)
  }

  async function finishRecording(mime: string) {
    try {
      const raw = new Blob(chunks.current, { type: mime || 'audio/webm' })
      if (!raw.size) throw new Error('The recording was empty.')
      const prepared = await prepareRecording(raw)
      const bytes = await prepared.blob.arrayBuffer()
      const blobId = crypto.randomUUID()
      await putBlob({ id: blobId, mime: 'audio/wav', bytes })
      setVoice({ kind: 'recording', blobId, durationSec: prepared.duration })
      setStatus('Recording saved on this device.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The recording could not be saved.')
    }
  }

  async function preview() {
    setError(null)
    if (voice.kind === 'builtin') {
      playBlob(wavBlob(speak(text, SAMPLE_RATE), SAMPLE_RATE))
      return
    }
    if (voice.kind === 'recording') {
      const stored = await getBlob(voice.blobId)
      if (!stored) {
        setError('That recording is missing.')
        return
      }
      playBlob(new Blob([stored.bytes], { type: stored.mime }))
      return
    }
    if (voice.kind === 'piper') {
      setStatus('Speaking on this device…')
      try {
        const spoken = await synthesize(voice.voiceId, text, (progress) => {
          if (progress.total) setStatus(`Speaking… ${Math.round((progress.loaded / progress.total) * 100)}%`)
        })
        playBlob(spoken)
        setStatus(null)
      } catch (caught) {
        setStatus(null)
        setError(caught instanceof Error ? caught.message : 'This voice could not speak on this device.')
      }
    }
  }

  async function leave() {
    const empty =
      statement.versions.length === 0 &&
      statement.voice.kind === 'none' &&
      statement.text.trim() === INTENT_PREFIX.trim() &&
      text.trim() === INTENT_PREFIX.trim() &&
      voice.kind === 'none'
    if (empty) {
      try {
        await removeStatement(statement.id)
      } catch {
        /* the list will still show it if delete failed */
      }
    }
    onBack()
  }

  async function onSave() {
    const trimmed = text.trim()
    if (!trimmed) {
      setError('Write the statement before saving.')
      return
    }
    try {
      await saveStatement(statement, { text: trimmed, voice, pause, repeats })
      onBack()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The statement could not be saved.')
    }
  }

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <button type="button" className="min-h-12 self-start font-semibold text-accenttext" onClick={() => void leave()}>
        Back
      </button>
      <h1 className="text-3xl font-semibold tracking-tight">Statement</h1>
      <label className="grid gap-2">
        <FieldLabel>Wording</FieldLabel>
        <textarea data-testid="statement-text" className="field min-h-36" value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <p className="text-sm leading-relaxed text-mist">The usual opening is “{INTENT_PREFIX.trim()}”. You can change it.</p>
      <Panel>
        <h2 className="text-xl font-semibold">Voice</h2>
        <div className="mt-3 grid gap-3">
          <div className="flex items-center justify-between gap-3">
            <span className="font-semibold">Your voice</span>
            {allows(settings.pro, 'recordVoice') ? null : <ProMark />}
          </div>
          {allows(settings.pro, 'recordVoice') ? (
            <div className="grid grid-cols-2 gap-2">
              {recording ? (
                <Button data-testid="stop-recording" onClick={stopRecording}>
                  Stop · {seconds}s
                </Button>
              ) : (
                <Button data-testid="record-voice" variant="secondary" onClick={() => void startRecording()}>
                  {voice.kind === 'recording' ? 'Re-record' : 'Record'}
                </Button>
              )}
              <Button variant="secondary" onClick={() => void preview()} disabled={voice.kind === 'none'}>
                Preview
              </Button>
            </div>
          ) : (
            <div className="grid gap-2">
              <ProPitch />
              {voice.kind === 'recording' ? (
                <Button variant="secondary" onClick={() => void preview()}>
                  Play saved recording
                </Button>
              ) : null}
            </div>
          )}
          <p className="text-sm text-mist">Silence at the start and end is trimmed. Recordings stay on this device. Computer voices below are included.</p>
          {allows(settings.pro, 'recordVoice') ? null : (
            <Button data-testid="preview-voice" variant="secondary" onClick={() => void preview()} disabled={voice.kind === 'none'}>
              Preview
            </Button>
          )}
          <label className="flex min-h-12 items-center gap-3">
            <input data-testid="voice-builtin" type="radio" name="voice" checked={voice.kind === 'builtin'} onChange={() => setVoice({ kind: 'builtin' })} />
            <span>Warm tone · built in · no download</span>
          </label>
          <p className="text-sm leading-relaxed text-mist">A simple voice made in the app. Natural voices below are neural models, downloaded only if you ask.</p>
          {NEURAL_VOICES.map((item) => {
            const ready = cached.includes(item.id)
            const selected = voice.kind === 'piper' && voice.voiceId === item.id
            return (
              <div key={item.id} className="rounded-2xl border border-line px-3 py-3">
                <label className="flex min-h-12 items-center gap-3">
                  <input
                    type="radio"
                    name="voice"
                    checked={selected}
                    disabled={!ready}
                    onChange={() => setVoice({ kind: 'piper', voiceId: item.id })}
                  />
                  <span>
                    <span className="font-semibold">{item.label}</span>
                    <span className="mt-0.5 block text-sm text-mist">
                      {item.detail} · {formatBytes(item.bytes)}
                    </span>
                  </span>
                </label>
                <p className="text-xs text-faint">{item.license}</p>
                <div className="mt-2 grid gap-2">
                  {ready ? (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        void removeVoice(item.id).then(() => {
                          setCached((list) => list.filter((id) => id !== item.id))
                          if (selected) setVoice({ kind: 'builtin' })
                        })
                      }}
                    >
                      Remove download
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setError(null)
                        setStatus(`Downloading ${item.label}…`)
                        void downloadVoice(item.id, (progress) => {
                          if (progress.total) setStatus(`Downloading ${item.label}… ${Math.round((progress.loaded / progress.total) * 100)}%`)
                        })
                          .then(() => {
                            setCached((list) => [...list, item.id])
                            setVoice({ kind: 'piper', voiceId: item.id })
                            setStatus(`${item.label} is saved on this device.`)
                          })
                          .catch((caught: unknown) => {
                            setStatus(null)
                            setError(caught instanceof Error ? caught.message : 'The voice could not be downloaded.')
                          })
                      }}
                    >
                      Download {formatBytes(item.bytes)}
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
          <p className="text-sm leading-relaxed text-mist">
            {ENGINE_NOTE} The shared engine is about {formatBytes(ENGINE_BYTES)} and is cached after the first voice.
          </p>
          <button
            type="button"
            className="min-h-12 text-left text-sm font-semibold text-accenttext"
            onClick={() => {
              if (!window.speechSynthesis) {
                setError('This browser has no quick voice preview.')
                return
              }
              window.speechSynthesis.cancel()
              window.speechSynthesis.speak(new SpeechSynthesisUtterance(text))
              setStatus('This preview uses the device voice. It is not part of the mix.')
            }}
          >
            Quick preview with this device’s voice. Not used in the mix.
          </button>
        </div>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Say this one</h2>
        <p className="mt-2 text-sm leading-relaxed text-mist">Overrides how many times the session says each statement. The pause still follows every time.</p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Button variant={repeats == null ? 'primary' : 'secondary'} onClick={() => setRepeats(null)}>
            Session
          </Button>
          {[1, 2, 3, 5].map((count) => (
            <Button key={count} variant={repeats === count ? 'primary' : 'secondary'} onClick={() => setRepeats(count)}>
              {count}
            </Button>
          ))}
        </div>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Pause after this one</h2>
        <p className="mt-2 text-sm leading-relaxed text-mist">Overrides the pause for the whole session. Use the quiet to picture the result.</p>
        <div className="mt-3 grid gap-2">
          <Button variant={pause == null ? 'primary' : 'secondary'} onClick={() => setPause(null)}>
            Use the session pause
          </Button>
          {(['off', 'short', 'medium', 'long'] as const).map((kind) => (
            <Button key={kind} variant={pause?.kind === kind ? 'primary' : 'secondary'} onClick={() => setPause({ kind })}>
              {pauseLabel({ kind })}
            </Button>
          ))}
          <Button variant={pause?.kind === 'custom' ? 'primary' : 'secondary'} onClick={() => setPause({ kind: 'custom', seconds: pause?.kind === 'custom' ? pause.seconds : 10 })}>
            Custom seconds
          </Button>
          {pause?.kind === 'custom' ? (
            <label className="grid gap-2">
              <FieldLabel>Seconds</FieldLabel>
              <input
                className="field"
                type="number"
                min={0}
                max={120}
                value={pause.seconds}
                onChange={(event) => setPause({ kind: 'custom', seconds: Number(event.target.value) })}
              />
            </label>
          ) : null}
        </div>
        {pause ? <p className="mt-2 text-sm text-mist">{pauseSeconds(pause)} seconds after this statement.</p> : null}
      </Panel>
      <button type="button" className="min-h-12 text-left font-semibold text-accenttext" data-testid="version-history" onClick={() => setShowHistory((open) => !open)}>
        {showHistory ? 'Hide earlier wordings' : `Earlier wordings (${statement.versions.length})`}
      </button>
      {showHistory ? (
        <Panel>
          {statement.versions.length ? (
            <ul className="grid gap-3">
              {statement.versions.map((version) => (
                <li key={`${version.at}-${version.text}`}>
                  <p className="text-sm text-mist">{formatWhen(version.at)}</p>
                  <p className="mt-1 leading-relaxed">{version.text}</p>
                  <button type="button" className="mt-1 min-h-12 font-semibold text-accenttext" onClick={() => setText(version.text)}>
                    Use this wording
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-mist">Edits are kept here with the date, once you change the wording and save.</p>
          )}
        </Panel>
      ) : null}
      {status ? (
        <p className="text-sm text-mist" role="status">
          {status}
        </p>
      ) : null}
      {error ? (
        <p className="text-bad" role="alert">
          {error}
        </p>
      ) : null}
      <audio ref={audio} controls className="w-full" playsInline />
      <Button data-testid="save-statement" onClick={() => void onSave()}>
        Save statement
      </Button>
      <Button
        variant="danger"
        onClick={() => {
          void removeStatement(statement.id)
            .then(onBack)
            .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'The statement could not be deleted.'))
        }}
      >
        Delete statement
      </Button>
    </div>
  )
}

async function prepareRecording(blob: Blob): Promise<{ blob: Blob; duration: number }> {
  const context = new AudioContext()
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer())
    const mono = mixToMono(buffer)
    const range = trimSilenceRange(mono, buffer.sampleRate)
    const sliced = mono.slice(range.start, range.end)
    const kept = sliced.length > buffer.sampleRate * 0.15 ? sliced : mono
    const normal = normalizePeak(kept, 0.9)
    return { blob: wavBlob(normal, buffer.sampleRate), duration: normal.length / buffer.sampleRate }
  } finally {
    await context.close()
  }
}
