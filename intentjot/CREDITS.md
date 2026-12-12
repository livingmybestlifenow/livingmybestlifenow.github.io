# Credits

IntentJot does not bundle copyrighted music.

## Music

Dawn, Hearth, Still, and Window are simple tones generated in the app (`app/src/music.ts`). They are original to this project and dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

A music file you pick stays on your device. IntentJot does not license that file.

## Built-in voice

The warm tone is a small formant synthesizer written for this app. It is not a neural voice and needs no download.

## Natural voices

[Piper](https://github.com/rhasspy/piper) (MIT) speaks on device through [`@mintplex-labs/piper-tts-web`](https://github.com/Mintplex-Labs/piper-tts-web) (MIT) and ONNX Runtime Web. Models are downloaded on demand from the `diffusionstudio/piper-voices` mirror and stored in this browser. They are not committed to the repo.

| Voice in the app | Piper id | Dataset license |
| --- | --- | --- |
| LJ | `en_US-ljspeech-medium` | Public domain (LJ Speech) |
| Cori | `en_GB-cori-medium` | Public domain (LibriVox) |
| Joe | `en_US-joe-medium` | CC0. This is a Piper voice name, not a recording of a person you know. |
| Northern | `en_GB-northern_english_male-medium` | CC BY-SA 4.0 |

Phonemes come from piper-phonemize, which includes eSpeak NG data (GPL-3.0). That engine is fetched when you download a natural voice. It is not part of the app bundle. See the [GPL-3.0](https://www.gnu.org/licenses/gpl-3.0.html).

## Type

[Outfit](https://fonts.google.com/specimen/Outfit) and [IBM Plex Mono](https://fonts.google.com/specimen/IBM+Plex+Mono) are under the SIL Open Font License.
