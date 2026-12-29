# BUILD PLAN

Purpose: scope, song assessment, milestones with exit tests, risks and open questions.
Last updated: 2026-12-29
Status: approved 2026-12-29. Milestones 0 to 5 are built. See Status below.

## Goal
A web app, shareable on GitHub, that turns an audio file into an editable guitar tab, plays it, syncs it to YouTube and keeps it in a library.

## Song assessment
Kept locally in docs/SONG_NOTES.md, which is not published.

## Milestones
Each ends with a working app, a demo and Pat's go-ahead.

| # | Deliverable | Exit test |
|---|---|---|
| 0 | Project skeleton, checks, CI, empty app shell | Clean clone installs, tests and builds |
| 1 | Library and tab player: import Guitar Pro and MusicXML, play, loop, slow down, save, back up | A tab survives reload and an export and import round trip |
| 2 | Editor: add, delete, move notes between strings, change timing, tuning, capo, undo | Pat tabs a 20 to 30 second passage by hand and saves it |
| 3 | Transcription for solo acoustic: file in, tap tempo, draft out, low-confidence notes marked | Benchmark recorded on the live songs; correcting a draft takes at most half the time of tabbing by hand |
| 4 | YouTube sync: link a video, set sync points, cursor follows, looping | Cursor stays visibly aligned through one full song |
| 5 | Full-band trial: guitar separation, bass and vocal filtering | Go or no-go by Pat on measured results |
| 6 | Release: README, license, notices, published app | Someone else uses it from the link without help |

Why this order: the editor comes before transcription because Pat's corrected passages become the answer key for measuring transcription.

## Status
| # | State | Exit test |
|---|---|---|
| 0 | Done | Clean install, tests and build pass |
| 1 | Done | Reload, export and import round trip pass in a browser |
| 2 | Built | Pat has not yet tabbed a passage by hand |
| 3 | Built | Correction time not measured. Needs checked passages from Pat |
| 4 | Built | Passes with a stand-in player. Not yet tried on a live YouTube video |
| 5 | Decided | ADR-0010: stereo sides, no separation model |
| 6 | Waiting | Needs a GitHub repository, then a first outside user |

## Version 0.2: two guitars
Requested by Pat on 2026-12-29. Built. Exit test still open: Pat checks one split song by ear.

## Out of scope for version 1
Accounts, cloud sync, public tab sharing, mobile editing, automatic bends and slides, bass and drum tabs.

## Risks
| Risk | Response |
|---|---|
| Full-band drafts are poor | Start with acoustic songs; Milestone 5 is a gate; allow guitar stem import |
| alphaTab's click detection does not suit editing | Prove note selection in the first days of Milestone 2 |
| Live tempo drifts | Tap tempo and movable bar lines, not one fixed tempo |
| Browser clears stored data | Request persistent storage; prompt for backups |

## Open questions
1. Which three passages will Pat check by ear, so accuracy can be measured?
2. Were the recordings made in E flat tuning? The audio points to standard (docs/SONG_NOTES.md).
