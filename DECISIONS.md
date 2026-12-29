# DECISIONS

Purpose: append-only log of architecture decisions (audited).
Last updated: 2026-12-29

Never edit a past entry. To change or accept one, add a new entry that refers to it.

---
## ADR-0001: Govern the repo with markdown files
- Date: 2026-12-29
- Status: accepted (directed by master_prompt.docx)
- Context: greenfield project that needs traceable work across sessions.
- Decision: nine governing files at the root, plus docs/BUILD_PLAN.md.
- Alternatives: everything in /docs; a wiki.
- Consequences: small overhead per task; full traceability.

## ADR-0002: Static browser app with no server
- Date: 2026-12-29
- Status: proposed
- Context: the app must be shareable on GitHub, handle private audio and cost little to run.
- Decision: TypeScript, React and Vite, deployable to GitHub Pages or run locally from a clone.
- Alternatives: Python backend (stronger model choice, but every user installs Python or we pay for GPUs); Electron or Tauri desktop app (more memory, but installers and signing).
- Consequences: no hosting bill and private by design. Limited by browser memory. No sync between devices.

## ADR-0003: alphaTab for display and playback, our own Score as source of truth
- Date: 2026-12-29
- Status: proposed
- Context: alphaTab renders and plays tab and supports external media sync. It is not an editor.
- Decision: wrap alphaTab in src/player and generate its model from ours.
- Alternatives: VexFlow (no player); edit alphaTab's model directly (ties saved files to its internals).
- Consequences: a conversion layer to maintain; the library format stays ours.

## ADR-0004: Basic Pitch ONNX model through onnxruntime-web
- Date: 2026-12-29
- Status: proposed
- Context: notes must be detected in the browser. The Python version processed each sample song in 3 to 10 seconds on 4 CPU cores.
- Decision: run the ONNX model and port the note-building step.
- Alternatives: @spotify/basic-pitch (ready made, but adds TensorFlow.js as a second runtime); newer research models (better reported scores, browser use and licensing unverified).
- Consequences: one runtime for all models. The port must be checked against Python output.

## ADR-0005: No cross-origin isolation
- Date: 2026-12-29
- Status: proposed
- Context: multithreaded WASM needs isolation headers. GitHub Pages cannot set them, and they can block the YouTube embed.
- Decision: use WebGPU where available, single-threaded WASM otherwise.
- Alternatives: service worker header workaround; separate page for transcription.
- Consequences: slower on browsers without WebGPU. YouTube sync stays reliable.

## ADR-0006: Guitar separation is a gated experiment
- Date: 2026-12-29
- Status: proposed
- Context: 8 of 13 sample songs are full-band. Separation is memory-heavy, untested here for guitar, and sources disagree on whether the htdemucs weights carry the MIT license.
- Decision: ship transcription without separation first. Then test it, with a go or no-go decision by Pat.
- Alternatives: build it in from the start; drop it.
- Consequences: full-band drafts will be weak at first. Fallback: user imports a guitar stem made elsewhere.

## ADR-0007: Audio stays out of git
- Date: 2026-12-29
- Status: proposed
- Context: Sample_Songs holds about 46 MB of MP3s. Git history is permanent once public.
- Decision: ignore Sample_Songs/ and all audio. Tests use generated audio.
- Alternatives: commit all songs; commit one short excerpt as a demo.
- Consequences: the song benchmark runs on Pat's machine, not in CI.

---
## ADR-0008: Pat approved ADR-0002, 0003, 0004 and 0007
- Date: 2026-12-29
- Status: accepted
- Context: Pat approved the build plan and asked for the full build without stops between milestones.
- Decision: those four stand as written. ADR-0005 and ADR-0006 are superseded below.
- Alternatives: none.
- Consequences: milestone demos were replaced by one review at the end.

## ADR-0009: WASM only, no WebGPU (supersedes ADR-0005)
- Date: 2026-12-29
- Status: accepted
- Context: with one thread, a 3.5 minute song takes about 17 seconds in Chromium.
- Decision: ship only the WASM runtime, single-threaded, with no isolation headers.
- Alternatives: add WebGPU (larger download, more to test, little to gain at this speed).
- Consequences: works in every current browser and leaves the YouTube embed alone.

## ADR-0010: No separation model in version 1, use the stereo sides instead (supersedes ADR-0006)
- Date: 2026-12-29
- Status: accepted
- Context: subtracting right from left cancels centered bass, kick and vocal. On seven of eight band recordings this cut notes below guitar range from 16 to 27% down to 0 to 3%, and more guitar-range notes were found. On the eighth, a narrower mix, it found fewer notes. Guitar separation models could not be tested, need about 140 MB or more, and have unclear weight licensing.
- Decision: offer mix, sides, left and right. Pick sides automatically for wide recordings.
- Alternatives: ship an untested model; ask users to run a separate tool.
- Consequences: no download or license risk. Centered guitars are lost with "sides". A guitar stem made elsewhere can be dropped in like any recording. These are range and count measures, not accuracy.

## ADR-0011: Suggest the tuning from open strings
- Date: 2026-12-29
- Status: accepted
- Context: the wrong tuning makes every fret wrong. The owner's recollection and the audio can disagree.
- Decision: compare how much of the sound falls on the open strings of standard, E flat and D standard. Show the numbers and let the user switch, keeping either the sound or the frets.
- Alternatives: always ask; always assume standard.
- Consequences: pitch alone cannot tell E flat tuning with a capo on fret 1 from standard tuning.

## ADR-0012: Public repository under the MIT license
- Date: 2026-12-29
- Status: accepted (Pat asked for a live link and left visibility to judgment)
- Context: free GitHub Pages needs a public repository.
- Decision: public, MIT. Recordings, song notes and the master prompt stay out.
- Alternatives: private repository on a paid plan.
- Consequences: anyone can read and reuse the code.
