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

## Install

Open `/intentjot/` in Chrome or Edge, then install the app. On iPhone, open it in Safari and use Share → Add to Home Screen. After the first load it works offline. Voice models are downloaded only when you ask, and then they stay on the device.

## Known limits

- **Screen lock.** Playback is a rendered audio file on an `<audio>` element with Media Session controls, which is what iPhone and Android can keep playing with the screen off. iOS can still stop the audio if you swipe the app away. Mixing happens before play. A quiet music bed runs during mixing so the audio session stays open.
- **Reminders.** A site cannot reliably schedule a background alarm. IntentJot downloads an `.ics` daily reminder. Scheduled notifications are offered only when the browser actually has them (it usually does not, and iPhone does not).
- **Natural voices.** Each Piper voice is about 60 MB, plus about 28 MB for the shared speech engine the first time. They download from Hugging Face, jsDelivr, and cdnjs, then cache on the device. Words are spoken locally. Synthesis can be slower than real time on a phone; the session is mixed before it plays. GitHub Pages cannot enable threaded WebAssembly, so this runs single-threaded. If a phone cannot run the model, use the built-in tone or your own recording.
- **Browser voice preview.** The device’s `speechSynthesis` voice can preview a line. It cannot be captured into the mix, and it is labeled that way.
- **Your music file.** It stays on the device. Use a file you have the right to play. The pads named Dawn, Hearth, Still, and Window are generated in the app.

Licenses for voices, the speech engine, and the generated music are in `CREDITS.md`.
