import { useRef, useState } from 'react'
import { deleteBlob, getBlob, putBlob } from '../db'
import { formatClock } from '../format'
import { activeRepeats, effectivePause, hasVoice, localDate, musicForSession, orderedForSession, pauseLabel, pauseSeconds, selectedStatements, sessionTooLong, utteranceRepeats } from '../logic'
import { crossfadeLoop, PADS, renderPad } from '../music'
import { renderMix } from '../render'
import { decodeToRate, samplesForStatement } from '../session'
import { deliverFile } from '../share'
import { useStore } from '../store'
import { allows } from '../tiers'
import { SAMPLE_RATE, type PauseChoice, type Segment, type Statement } from '../types'
import { Button, FieldLabel, Panel, ProMark, ProPitch } from '../ui'
import { wavBlob } from '../wav'

const PAUSES: PauseChoice[] = [{ kind: 'off' }, { kind: 'short' }, { kind: 'medium' }, { kind: 'long' }]

export function ListenScreen() {
  const { areas, statements, settings, actions, updateSettings, saveAction, markListen } = useStore()
  const voiced = selectedStatements(areas, statements, { ...settings, pickAll: true, pickedIds: [] })
  const chosen = orderedForSession(selectedStatements(areas, statements, settings), settings, 1)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [segments, setSegments] = useState<Segment[]>([])
  const [playhead, setPlayhead] = useState(0)
  const [mixUrl, setMixUrl] = useState<string | null>(null)
  const [samples, setSamples] = useState<Float32Array | null>(null)
  const [askAction, setAskAction] = useState(false)
  const [round, setRound] = useState(1)
  const [musicOnly, setMusicOnly] = useState(false)
  const [passSeconds, setPassSeconds] = useState<number | null>(null)
  const [actionText, setActionText] = useState('')
  const audio = useRef<HTMLAudioElement | null>(null)
  const marked = useRef(false)
  const bedUrl = useRef<string | null>(null)
  const todayAction = actions.find((item) => item.date === localDate())
  const active = segments.find((segment) => playhead >= segment.start && playhead < segment.end)
  const feeling = active ? playhead >= active.voiceEnd : false
  const playbackMusic = musicForSession(settings)

  function toggleStatement(statement: Statement) {
    const ids = settings.pickAll ? voiced.map((item) => item.id) : settings.pickedIds.filter((id) => voiced.some((item) => item.id === id))
    const next = ids.includes(statement.id) ? ids.filter((id) => id !== statement.id) : [...ids, statement.id]
    const all = voiced.length > 0 && voiced.every((item) => next.includes(item.id))
    void updateSettings({ pickAll: all, pickedIds: all ? [] : next })
  }

  async function onMusicFile(file: File) {
    if (!allows(settings.pro, 'importMusic')) return
    const bytes = await file.arrayBuffer()
    if (settings.music.kind === 'file') await deleteBlob(settings.music.blobId)
    const blobId = crypto.randomUUID()
    await putBlob({ id: blobId, mime: file.type || 'application/octet-stream', bytes })
    await updateSettings({ music: { kind: 'file', blobId, name: file.name } })
  }

  async function renderSession() {
    const list = orderedForSession(selectedStatements(areas, statements, settings), settings, Date.now() & 0xfffffff || 1)
    if (!list.length) {
      setError('Choose at least one statement that has a voice.')
      return
    }
    setError(null)
    setBusy(true)
    setAskAction(false)
    setMusicOnly(false)
    setRound(1)
    marked.current = false
    const player = audio.current
    const bed = wavBlob(renderPad(playbackMusic.kind === 'pad' ? playbackMusic.id : 'dawn', SAMPLE_RATE, 2), SAMPLE_RATE)
    if (bedUrl.current) URL.revokeObjectURL(bedUrl.current)
    const quiet = URL.createObjectURL(bed)
    bedUrl.current = quiet
    if (player) {
      player.loop = true
      player.src = quiet
      try {
        await player.play()
      } catch {
        /* the mix still plays from the button if the bed was blocked */
      }
    }
    try {
      const voices: Float32Array[] = []
      const items: { id: string; text: string; duration: number; pause: number }[] = []
      let index = 0
      const totalUtterances = list.reduce((sum, statement) => sum + utteranceRepeats(statement, settings), 0)
      for (const statement of list) {
        const spoken = await samplesForStatement(statement, (progress) => {
          if (progress.phase === 'download' && progress.total) setStatus(`Downloading a voice… ${Math.round((progress.loaded / progress.total) * 100)}%`)
        })
        if (spoken.length < SAMPLE_RATE * 0.05) throw new Error(`“${statement.text}” did not produce audio.`)
        const pause = pauseSeconds(effectivePause(statement, settings))
        const times = utteranceRepeats(statement, settings)
        for (let time = 0; time < times; time += 1) {
          index += 1
          setStatus(`Preparing ${index} of ${totalUtterances}`)
          voices.push(spoken)
          items.push({ id: statement.id, text: statement.text, duration: spoken.length / SAMPLE_RATE, pause })
        }
      }
      let musicSamples: Float32Array | null = null
      if (playbackMusic.kind === 'pad') musicSamples = renderPad(playbackMusic.id, SAMPLE_RATE)
      if (playbackMusic.kind === 'file') {
        const stored = await getBlob(playbackMusic.blobId)
        if (!stored) throw new Error('That music file is missing on this device.')
        musicSamples = await decodeToRate(new Blob([stored.bytes], { type: stored.mime }), SAMPLE_RATE)
      }
      setStatus('Mixing…')
      const mixed = await renderMix({
        voices,
        items,
        music: musicSamples,
        sampleRate: SAMPLE_RATE,
        voiceVolume: settings.voiceVolume,
        musicVolume: settings.musicVolume,
        duck: settings.duck,
        fadeSec: settings.fadeSec,
        musicEnding: settings.musicEnding,
      })
      if (sessionTooLong(mixed.duration)) throw new Error('That session is over 20 minutes. Shorten it and try again.')
      if (mixUrl) URL.revokeObjectURL(mixUrl)
      const url = URL.createObjectURL(mixed.wav)
      setMixUrl(url)
      setSamples(mixed.samples)
      setSegments(mixed.segments)
      setPassSeconds(mixed.duration)
      if (player) {
        player.loop = settings.playRounds === 0
        player.src = url
        player.currentTime = 0
        bindMediaSession(player, 'Intention statements')
        try {
          await player.play()
        } catch {
          setStatus('Tap play on the player.')
          setBusy(false)
          return
        }
      }
      setStatus(null)
    } catch (caught) {
      player?.pause()
      setError(caught instanceof Error ? caught.message : 'The session could not be mixed.')
    } finally {
      setBusy(false)
    }
  }

  async function playMusicAlone() {
    setError(null)
    setMusicOnly(true)
    setAskAction(false)
    setRound(1)
    try {
      let musicSamples: Float32Array
      if (playbackMusic.kind === 'pad') musicSamples = renderPad(playbackMusic.id, SAMPLE_RATE, 16)
      else {
        const stored = await getBlob(playbackMusic.blobId)
        if (!stored) throw new Error('That music file is missing on this device.')
        musicSamples = await decodeToRate(new Blob([stored.bytes], { type: stored.mime }), SAMPLE_RATE)
      }
      const looped = crossfadeLoop(musicSamples, Math.floor(SAMPLE_RATE * 0.06))
      if (mixUrl) URL.revokeObjectURL(mixUrl)
      const url = URL.createObjectURL(wavBlob(looped, SAMPLE_RATE))
      setMixUrl(url)
      setSamples(null)
      setSegments([])
      const player = audio.current
      if (!player) return
      player.loop = true
      player.src = url
      bindMediaSession(player, 'Music')
      await player.play()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The music could not play.')
    }
  }

  async function exportWav() {
    if (!allows(settings.pro, 'audioExport') || !mixUrl) return
    const response = await fetch(mixUrl)
    await deliverFile('intentjot-session.wav', await response.blob())
  }

  async function exportMp3() {
    if (!allows(settings.pro, 'audioExport') || !samples) return
    const { encodeMp3 } = await import('../mp3')
    await deliverFile('intentjot-session.mp3', encodeMp3(samples, SAMPLE_RATE))
  }

  const checked = (statement: Statement) => (settings.pickAll ? hasVoice(statement) : settings.pickedIds.includes(statement.id))

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="text-3xl font-semibold tracking-tight">Listen</h1>
      <p className="leading-relaxed text-mist">The session is mixed on this device, then played as a file so it can keep going when the screen locks.</p>
      <Panel className="grid gap-3">
        <h2 className="text-xl font-semibold">What to include</h2>
        {areas
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((area) => {
            const rows = statements.filter((statement) => statement.areaId === area.id).sort((a, b) => a.order - b.order)
            if (!rows.length) return null
            return (
              <div key={area.id} className="grid gap-2">
                <p className="font-semibold">{area.name}</p>
                {rows.map((statement) => (
                  <label key={statement.id} className="flex min-h-12 items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1 size-5"
                      disabled={!hasVoice(statement)}
                      checked={hasVoice(statement) && checked(statement)}
                      onChange={() => toggleStatement(statement)}
                    />
                    <span>
                      <span className="block leading-snug">{statement.text}</span>
                      <span className="text-sm text-mist">{hasVoice(statement) ? 'Ready' : 'Add a voice first'}</span>
                    </span>
                  </label>
                ))}
              </div>
            )
          })}
        <p className="text-sm text-mist">{chosen.length} ready for this session.</p>
      </Panel>
      <Panel className="grid gap-3">
        <h2 className="text-xl font-semibold">Feel it</h2>
        <p className="text-sm leading-relaxed text-mist">After each statement, the music holds while you picture the result.</p>
        <div className="grid grid-cols-2 gap-2">
          {PAUSES.map((choice) => (
            <Button
              key={choice.kind}
              data-testid={`pause-${choice.kind}`}
              variant={settings.pause.kind === choice.kind ? 'primary' : 'secondary'}
              onClick={() => void updateSettings({ pause: choice })}
            >
              {pauseLabel(choice)}
            </Button>
          ))}
        </div>
        <label className="grid gap-2">
          <FieldLabel>Custom seconds</FieldLabel>
          <input
            data-testid="pause-custom"
            className="field"
            type="number"
            min={0}
            max={120}
            value={settings.pause.kind === 'custom' ? settings.pause.seconds : 10}
            onChange={(event) => void updateSettings({ pause: { kind: 'custom', seconds: Number(event.target.value) } })}
          />
        </label>
        <p className="text-sm font-semibold">Say each statement</p>
        <p className="text-sm leading-relaxed text-mist">The pause still follows every time. This count is part of the downloaded mix. A statement can override it.</p>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <Button variant="secondary" onClick={() => void updateSettings({ repeats: activeRepeats(settings.repeats - 1) })}>
            Fewer
          </Button>
          <p className="min-w-16 text-center font-mono text-2xl" data-testid="repeats">
            {settings.repeats}
          </p>
          <Button variant="secondary" onClick={() => void updateSettings({ repeats: activeRepeats(settings.repeats + 1) })}>
            More
          </Button>
        </div>
        <p className="text-sm font-semibold">Play the whole session</p>
        <p className="text-sm leading-relaxed text-mist">This repeats the same file. It is not copied into the download.</p>
        <div className="grid grid-cols-2 gap-2">
          {[
            [1, 'Once'],
            [2, '2 times'],
            [3, '3 times'],
            [5, '5 times'],
            [0, 'Until I stop'],
          ].map(([value, label]) => (
            <Button
              key={value}
              data-testid={`play-rounds-${value}`}
              variant={settings.playRounds === value ? 'primary' : 'secondary'}
              onClick={() => void updateSettings({ playRounds: Number(value) })}
            >
              {label}
            </Button>
          ))}
        </div>
        <label className="flex min-h-12 items-center gap-3">
          <input data-testid="shuffle" type="checkbox" className="size-5" checked={settings.shuffle} onChange={(event) => void updateSettings({ shuffle: event.target.checked })} />
          <span>Shuffle the order</span>
        </label>
      </Panel>
      <Panel className="grid gap-3">
        <h2 className="text-xl font-semibold">Music</h2>
        {PADS.map((pad) => (
          <Button
            key={pad.id}
            data-testid={`music-${pad.id}`}
            variant={settings.music.kind === 'pad' && settings.music.id === pad.id ? 'primary' : 'secondary'}
            onClick={() => void updateSettings({ music: { kind: 'pad', id: pad.id } })}
          >
            {pad.label} · {pad.detail}
          </Button>
        ))}
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold">Your music</h3>
          {allows(settings.pro, 'importMusic') ? null : <ProMark />}
        </div>
        {allows(settings.pro, 'importMusic') ? (
          <label className="grid gap-2">
            <FieldLabel>Audio file from this device</FieldLabel>
            <input
              data-testid="music-file"
              className="field"
              type="file"
              accept="audio/*"
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) void onMusicFile(file).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'That file could not be saved.'))
              }}
            />
            {settings.music.kind === 'file' ? <p className="text-sm text-mist">Using {settings.music.name}. It stays on this device. Use a track you have the right to play.</p> : null}
          </label>
        ) : (
          <ProPitch />
        )}
        {settings.music.kind === 'file' && !settings.pro ? <p className="text-sm text-mist">Your file is saved. This session uses Dawn until Pro is on.</p> : null}
        <Button data-testid="music-only" variant="secondary" onClick={() => void playMusicAlone()}>
          Play music on loop
        </Button>
        <label className="grid gap-1">
          <span className="flex justify-between text-sm font-semibold text-mist">
            Voice <span className="font-mono">{Math.round(settings.voiceVolume * 100)}%</span>
          </span>
          <input type="range" min={0} max={1} step={0.05} value={settings.voiceVolume} onChange={(event) => void updateSettings({ voiceVolume: Number(event.target.value) })} />
        </label>
        <label className="grid gap-1">
          <span className="flex justify-between text-sm font-semibold text-mist">
            Music <span className="font-mono">{Math.round(settings.musicVolume * 100)}%</span>
          </span>
          <input type="range" min={0} max={1} step={0.05} value={settings.musicVolume} onChange={(event) => void updateSettings({ musicVolume: Number(event.target.value) })} />
        </label>
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" className="size-5" checked={settings.duck} onChange={(event) => void updateSettings({ duck: event.target.checked })} />
          <span>Lower the music under the voice</span>
        </label>
        <label className="grid gap-1">
          <span className="flex justify-between text-sm font-semibold text-mist">
            Fade <span className="font-mono">{settings.fadeSec}s</span>
          </span>
          <input type="range" min={0} max={8} step={1} value={settings.fadeSec} onChange={(event) => void updateSettings({ fadeSec: Number(event.target.value) })} />
        </label>
        <p className="text-sm font-semibold">When statements finish</p>
        <div className="grid gap-2">
          <Button
            data-testid="music-end-fade"
            variant={settings.musicEnding === 'fade' ? 'primary' : 'secondary'}
            onClick={() => void updateSettings({ musicEnding: 'fade' })}
          >
            Fade out
          </Button>
          <Button
            data-testid="music-end-finish"
            variant={settings.musicEnding === 'finish' ? 'primary' : 'secondary'}
            onClick={() => void updateSettings({ musicEnding: 'finish' })}
          >
            Let the song finish
          </Button>
        </div>
        <p className="text-sm leading-relaxed text-mist">
          {settings.musicEnding === 'finish'
            ? 'After the last line, the music keeps going until this loop ends, then stops. That extra time is at most one song, and the whole pass stays within 20 minutes. Each replay of the session includes it. The download does too. Playing the session several times does not copy those extra rounds into the file.'
            : 'Music fades out shortly after the last line. That is the default.'}
        </p>
        <p className="text-sm font-semibold" data-testid="session-length">
          {passSeconds == null
            ? 'The length of this pass shows here after you play.'
            : `This pass is ${formatClock(passSeconds)}.`}
        </p>
      </Panel>
      <Button data-testid="render-session" disabled={busy || chosen.length === 0} onClick={() => void renderSession()}>
        {busy ? 'Mixing…' : 'Play session'}
      </Button>
      {status ? (
        <p role="status" className="text-mist">
          {status}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-bad">
          {error}
        </p>
      ) : null}
      {active ? (
        <Panel data-testid="session-line">
          <p className="text-sm font-semibold text-mist">{feeling ? 'Picture the result' : 'Listen'}</p>
          <p className="mt-2 text-2xl font-semibold leading-snug">{active.text}</p>
        </Panel>
      ) : null}
      <audio
        ref={audio}
        data-testid="session-audio"
        controls
        playsInline
        className="w-full"
        onTimeUpdate={(event) => {
          const element = event.currentTarget
          setPlayhead(element.currentTime)
          if (!marked.current && element.currentTime > 8) {
            marked.current = true
            void markListen(element.currentTime)
          }
          if ('mediaSession' in navigator && Number.isFinite(element.duration)) {
            try {
              navigator.mediaSession.setPositionState({ duration: element.duration, playbackRate: 1, position: Math.min(element.currentTime, element.duration) })
            } catch {
              /* some browsers reject the position while metadata is loading */
            }
          }
        }}
        onEnded={(event) => {
          const element = event.currentTarget
          void markListen(element.duration || element.currentTime)
          if (musicOnly || settings.playRounds === 0) return
          if (round < settings.playRounds) {
            const next = round + 1
            setRound(next)
            element.currentTime = 0
            void element.play()
            return
          }
          setAskAction(true)
        }}
      />
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">Save the mix</h2>
        {allows(settings.pro, 'audioExport') ? null : <ProMark />}
      </div>
      {allows(settings.pro, 'audioExport') ? (
        <div className="grid gap-2">
          <Button data-testid="export-wav" variant="secondary" disabled={!mixUrl} onClick={() => void exportWav()}>
            Download WAV
          </Button>
          <Button data-testid="export-mp3" variant="secondary" disabled={!samples} onClick={() => void exportMp3()}>
            Download MP3
          </Button>
        </div>
      ) : (
        <ProPitch />
      )}
      {askAction ? (
        <Panel className="grid gap-3">
          <h2 className="text-xl font-semibold">One action for today</h2>
          <p className="text-sm leading-relaxed text-mist">Optional. One thing you will do because of what you just heard.</p>
          <textarea data-testid="today-action" className="field min-h-28" value={actionText} onChange={(event) => setActionText(event.target.value)} />
          <Button
            onClick={() => {
              void saveAction(actionText).then(() => setAskAction(false))
            }}
          >
            Save action
          </Button>
          <Button variant="quiet" onClick={() => setAskAction(false)}>
            Not today
          </Button>
        </Panel>
      ) : todayAction ? (
        <p className="text-sm text-mist">Today’s action: {todayAction.text}</p>
      ) : null}
      <p className="text-sm text-faint" data-testid="play-round">
        {musicOnly ? 'Music only, looping' : settings.playRounds === 0 ? 'Session looping until you stop' : `Round ${round} of ${settings.playRounds}`} · {formatClock(playhead)}
      </p>
      <p className="text-sm leading-relaxed text-faint">The downloaded mix is one pass, with each statement said as many times as you set above. Extra session rounds stay on this player.</p>
    </div>
  )
}

function bindMediaSession(audio: HTMLAudioElement, title: string) {
  if (!('mediaSession' in navigator)) return
  navigator.mediaSession.metadata = new MediaMetadata({
    title,
    artist: 'IntentJot',
    album: 'IntentJot',
    artwork: [
      { src: '/intentjot/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/intentjot/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  })
  const set = (name: MediaSessionAction, handler: MediaSessionActionHandler) => {
    try {
      navigator.mediaSession.setActionHandler(name, handler)
    } catch {
      /* this browser does not support that control */
    }
  }
  set('play', () => void audio.play())
  set('pause', () => audio.pause())
  set('seekbackward', () => {
    audio.currentTime = Math.max(0, audio.currentTime - 10)
  })
  set('seekforward', () => {
    audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 10)
  })
  set('seekto', (details) => {
    if (details.seekTime != null) audio.currentTime = details.seekTime
  })
}
