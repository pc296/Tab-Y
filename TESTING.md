# TESTING

Purpose: test strategy, how to run tests, and what "verified" means.
Last updated: 2026-12-29

**Rule: new logic ships with tests.** Run `npm run build` before the browser tests.

| Layer | Tool | Covers | Command |
|---|---|---|---|
| Unit | Vitest | domain, fingering, timing, editor commands, migrations | `npm test` |
| Integration | Vitest | import to Score to alphaTab; pipeline on generated audio; library round trip | `npm test` |
| Browser | Playwright | import, play, edit, save, reload, export | `npm run test:e2e` |
| Synthetic benchmark | Script | Generated guitar with a known answer, five playing patterns | `npm run bench:synthetic` |
| Song benchmark | Local script | Real songs, scored when a checked tab exists | `npm run bench -- <folder>` |

## Coverage
- domain, fingering, library: 90% of lines. Elsewhere: judged by risk, no quota.

## Transcription benchmark
- Truth set: tabs corrected and approved by Pat, saved as score JSON in `bench/truth/<file name>.json`. Until these exist, no accuracy claim is made for real recordings.
- Synthetic baseline, 2026-12-29: mean F1 0.79 (arpeggios 0.91, ringing strums 0.71, short strums 0.72, held chords 0.92, fingerpicking 0.69). Plucked-string synthesis is simpler than a real guitar, so treat this as a regression check, not a promise.
- Report note precision, recall and F1 (pitch, 50 ms onset), and separately string and fret accuracy.
- Report correction time. This is the number that matters to the user.
- Two-guitar split baseline, 2026-12-29, generated audio: 91 to 93% of notes on the right guitar when panned moderately or wider, 83% when narrow, and almost none when nearly mono. Real recordings have not been scored.
- Keep at least one excerpt out of tuning to catch overfitting.

## Verified means
1. All automated checks pass from a clean install.
2. The feature was used in a real browser.
3. For transcription, benchmark results are recorded before and after.
4. YouTube sync is tested against a stand-in player in CI, and by hand on a live video. **The live check has not been done yet.**
