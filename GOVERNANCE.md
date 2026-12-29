# GOVERNANCE

Purpose: master index of the files that govern this repo. Re-read at the start of every work session.
Last updated: 2026-12-29

**Rule: Before any task, read PREFLIGHT.md; after any task, complete POSTFLIGHT.md.**

| File | What it is for | Read when | Update when |
|---|---|---|---|
| GOVERNANCE.md | This index and the standing rules | Start of every session | A governing file is added, moved or removed |
| PREFLIGHT.md | Checklist before touching code | Before every task | The process changes |
| POSTFLIGHT.md | Gate before a task is called done | After every task | The process changes |
| ARCHITECTURE.md | Map of components, data flow, boundaries | Preflight | Structure changes |
| CONVENTIONS.md | How code is written here | Preflight | A rule is added or changed |
| DECISIONS.md | Append-only decision records | Before revisiting a choice | Any non-trivial choice |
| TESTING.md | Test strategy and what "verified" means | Preflight | Strategy or tooling changes |
| LESSONS.md | Mistakes, causes, rules adopted | Preflight | Any mistake or surprise |
| CHANGELOG.md | Record of meaningful changes | When tracing history | Every code change |
| docs/BUILD_PLAN.md | Milestones, exit tests, open questions, song assessment | Start of every milestone | Scope, order or status changes |

Governing files sit at the repo root. The build plan is in /docs because it is a planning document, not a standing rule.

## Standing rules

1. Preflight before work, postflight after. No exceptions for non-trivial changes.
2. Non-trivial decision: DECISIONS.md. Meaningful change: CHANGELOG.md. Mistake: LESSONS.md.
3. Ambiguous or under-specified: STOP and ask. Group questions into one round.
4. Keep these files current. Stale governance is worse than none.
5. Terse, high-signal output. Diffs over reprints. Reasoning goes in these files, not long chat messages.
6. All work stays inside this folder. Files in Sample_Songs/ are read-only.
7. Version 1 was approved by Pat on 2026-12-29. New features outside docs/BUILD_PLAN.md need his go-ahead.
