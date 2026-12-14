# IntentJot

Intention statements on this device. Write them, listen with music, pause to picture the result, then pick one action.

IntentJot is a personal growth tool, not medical or mental-health treatment.

Hearing your own words, repeated, helps them stick. The practice follows [Joe Wooten’s note on intention statements](https://joewooten.substack.com/p/intention-statements).

## Free and Pro

There is no payment in this sandbox. **More** has a switch that turns Pro on for the one-month test.

Free:

- The six life areas (Spiritual, Mind, Family, Health, Social, Finances). You can rename, reorder, add, and delete areas.
- 3 statements in each area (`FREE_STATEMENTS_PER_AREA` in `app/src/tiers.ts`).
- Computer voices: the built-in tone, and the natural Piper voices after you download them.

Pro (local flag only):

- Record statements in your own voice.
- Import your own music.
- Export the rendered session (WAV and MP3).
- Unlimited statements.

Pricing copy, marked coming soon: about $2.99/mo, $24.99/yr, or a lifetime option. Nothing is charged.

CSV export and the backup zip stay available either way. Those are your data, not the session mix.

## Import from a document

On Words or More, choose **Import from document**. Parsing happens on this device. Nothing is uploaded.

Supported: `.docx` (Word, or Google Docs downloaded as Word), `.odt`, `.rtf`, `.txt`, `.md`, and text you paste. Lines shorter than 8 characters are skipped. Headings that match a life area, or a short line ending in a colon, group the lines that follow. Other lines use the area you pick. You see every line, and any “I am / I will / I have” rewrite, before it is saved.

Not supported: old Word `.doc` and PDF. Save as `.docx` or paste. Files over 5 MB are refused.

Free still stops at 3 statements in an area. Extra lines stay visible and are marked; Pro removes the cap. A rewritten line keeps the original wording in that statement’s history.

## Repeats

Saying each statement more than once is part of the mixed file, and the pause still follows every time. A single statement can override that count.

Playing the whole session 2, 3, or 5 times, or until you stop, replays the same file. Those extra passes are not copied into a download. Music loops with a short crossfade, and you can play the music alone.

## When the music ends

On Listen, **When statements finish** is free.

**Fade out** is the default. The bed fades shortly after the last line.

**Let the song finish** keeps the music going until the end of the loop that is already playing, then stops with a very short fade so it does not click. A 5 minute session with a 2 minute song that is halfway through its third loop waits about 1 more minute. The extra time is never more than one song, and the whole pass stays within 20 minutes. The length of that pass is shown on Listen after you play. Ducking lets the music come back up during the wait. Bundled pads, generated beds, and a file you imported all use the same rule. Each time you replay the session, that ending is included, because it is part of the file. Saying a statement more than once is already inside the file, before this ending.

## Install

Open `/intentjot/` in Chrome or Edge, then install the app. On iPhone, open it in Safari and use Share → Add to Home Screen. After the first load it works offline. Voice models are downloaded only when you ask, and then they stay on the device.

## Known limits

- **Screen lock.** Playback is a rendered audio file on an `<audio>` element with Media Session controls, which is what iPhone and Android can keep playing with the screen off. iOS can still stop the audio if you swipe the app away. Mixing happens before play. A quiet music bed runs during mixing so the audio session stays open.
- **Reminders.** A site cannot reliably schedule a background alarm. IntentJot downloads an `.ics` daily reminder. Scheduled notifications are offered only when the browser actually has them (it usually does not, and iPhone does not).
- **Natural voices.** Each Piper voice is about 60 MB, plus about 28 MB for the shared speech engine the first time. They download from Hugging Face, jsDelivr, and cdnjs, then cache on the device. Words are spoken locally. Synthesis can be slower than real time on a phone; the session is mixed before it plays. GitHub Pages cannot enable threaded WebAssembly, so this runs single-threaded. If a phone cannot run the model, use the built-in tone or your own recording.
- **Browser voice preview.** The device’s `speechSynthesis` voice can preview a line. It cannot be captured into the mix, and it is labeled that way.
- **Your music file.** It stays on the device. Use a file you have the right to play. The pads named Dawn, Hearth, Still, and Window are generated in the app.

Licenses for voices, the speech engine, and the generated music are in `CREDITS.md`.
