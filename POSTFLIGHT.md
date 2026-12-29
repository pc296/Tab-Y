# POSTFLIGHT

Purpose: verification gate to run AFTER code changes and BEFORE calling a task done.
Last updated: 2026-12-29

A task is not done until every applicable box passes.

- [ ] Tests written for new logic, and the full suite passes (TESTING.md).
- [ ] Type check, lint and production build pass.
- [ ] User-facing change was exercised in a real browser, not only in unit tests.
- [ ] Transcription change: benchmark re-run, before and after recorded.
- [ ] CONVENTIONS.md followed.
- [ ] CHANGELOG.md updated.
- [ ] New decisions logged (DECISIONS.md).
- [ ] New mistakes or insights logged (LESSONS.md).
- [ ] ARCHITECTURE.md updated if structure changed.
- [ ] No audio, secrets or personal data staged for commit.
- [ ] Failures and untested areas reported plainly.
