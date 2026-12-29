# CONVENTIONS

Purpose: single source of truth for how code is written here.
Last updated: 2026-12-29

## Language and tools
- TypeScript, `strict` on, ES modules. Node 22 LTS for tooling. npm with a committed lockfile.
- React function components. Vite for build.
- Prettier formats, ESLint lints. Neither is argued with by hand. CI fails on either.

## Naming and layout
- Folders and modules follow ARCHITECTURE.md. Tests sit beside code as `name.test.ts`.
- Files: `kebab-case.ts`; React components: `PascalCase.tsx`. Types: PascalCase. Values: camelCase.
- Put units in names: `startMs`, `tempoBpm`. Pitch is a MIDI number. String 1 is high E.

## Errors
- Expected failures (bad file, unsupported browser, full storage) return a typed result and a plain message with a next step.
- Unexpected failures throw and reach one error boundary. Never swallow an error.
- Long jobs show progress and can be cancelled.

## Commits
- Conventional Commits: `feat|fix|docs|test|refactor|chore(scope): summary`. One logical change each.

## Always
- Pure logic in domain and fingering, tested without a browser.
- Save before any destructive library action, or make it undoable.
- Keyboard access for every player and editor action.

## Never
- Never use `any` without a comment giving the reason.
- Never commit audio, secrets, song notes or model files over 10 MB.
- Never write to Sample_Songs/.
- Never extract audio from YouTube, Spotify or Apple Music.
- Never present a transcription as finished. It is a draft until a person reviews it.
