# CHANGELOG

Purpose: human-readable, reverse-chronological record of meaningful changes (Keep a Changelog style).
Last updated: 2026-12-29

## [Unreleased]

### Fixed
- 2026-12-30: the edit cursor's box moves together with the cursor instead of one step behind. This had blocked publishing.
- 2026-12-30: browser checks wait for the sheet to finish drawing, and failed checks show on the GitHub summary page.

## [0.2.0] - 2026-12-29

### Added
- Two guitars in one tab, with their own tuning, capo, fingering, mute and solo.
- Automatic split by left and right, a separate recording per guitar, and an empty second part.
- Moving notes, beats or ranges of bars between guitars (G and Shift+G).
- Two-track Guitar Pro import and export.

### Changed
- Saved tabs use format 2. Tabs, versions and backups from 0.1 are upgraded when opened. Backups made by 0.2 do not open in 0.1.
- Wide recordings are now heard one channel at a time instead of through the sides only.

## [0.1.0] - 2026-12-29

### Added
- 2026-12-29: version 0.1.0. Library with search, versions and backups. Tab player with synth, recording and YouTube sources, speed, loop, click and count-in. Keyboard and mouse editor with undo. Transcription from audio with tempo, meter and detail controls, tuning suggestion and marks on unsure notes. Guitar Pro and MusicXML import; Guitar Pro, text, print and Tab-y export. Tests, benchmarks and a GitHub Pages workflow.
- 2026-12-29: governance files and docs/BUILD_PLAN.md. No application code.
