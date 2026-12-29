# ARCHITECTURE

Purpose: living map of the system: components, responsibilities, data flow, boundaries, dependencies.
Last updated: 2026-12-29
Status: matches the code as of version 0.2.0.

## Overview

A static web app. Everything runs in the user's browser: no server, no accounts, no audio uploads.

```
 audio file --> [transcribe worker] --> draft Score --+
                                                      v
 GP / MusicXML --> [import] ---------------------> [Score] <--> [editor]
                                                    |   ^
                                      [player] <----+   +----> [library] <--> IndexedDB
                                      /   |   \                    |
                                synth  audio  YouTube          export / import file
```

## Transcription pipeline (Web Worker)

```
decode -> pick mix, sides, one channel, or both channels for two guitars -> detect notes -> join re-triggered notes   (worker, once)
clean up -> beats and bars -> strings and frets -> draft Score                        (page, on every setting change)
```

What the worker heard is saved with the tab, so tempo, meter and detail can change without listening again.
Each stage is a separate file, so a better model can replace one stage alone.

## Modules

| Module | Responsibility | Must not |
|---|---|---|
| src/domain | Score, tuning, capo, sync points, validation. Pure TypeScript | Import UI, browser or alphaTab code |
| src/transcribe | Pipeline above. `hear.ts` runs in the worker, `layout.ts` on the page | Touch the UI or storage |
| src/fingering | Assign string and fret at lowest hand movement; list alternatives | Change pitch or timing |
| src/player | Wrap alphaTab; synth, original audio and YouTube sources; loop, speed | Own the Score |
| src/editor | Edit commands with undo and redo | Edit alphaTab's model directly |
| src/library | Save, search, version, export, import | Know about rendering |
| src/ui | React screens | Hold business logic |

## Data rules

- A Song holds one or two guitar parts with the same bars and time signatures (`song.ts`). Each part has its own tuning and capo. Edit commands work on one part through `partScore`; commands that touch bars or both guitars are in `song-commands.ts`.
- Our Song is the source of truth. alphaTab's model is generated from it and thrown away.
- Every transcribed note keeps its confidence and origin (model or human).
- Saved records carry a schema version. Every schema change ships with a migration.

## External dependencies

| Dependency | Use | License | Note |
|---|---|---|---|
| alphaTab 1.10 | Render and play tab | MPL-2.0 | A renderer, not an editor |
| Basic Pitch model | Note detection | Apache-2.0 | Small, ships with the app |
| onnxruntime-web | Run the model in the browser | MIT | Single-threaded WASM (ADR-0009) |
| Dexie | IndexedDB access | Apache-2.0 | |
| YouTube IFrame player | Synced playback | YouTube terms | Needs internet and an http(s) page |

## Boundaries

- YouTube is for playback only. The app never extracts, downloads or analyzes its audio.
- Audio leaves the device in no case.
- No cross-origin isolation headers: they can block the YouTube embed (ADR-0005).
