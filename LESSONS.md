# LESSONS

Purpose: running log of mistakes, root causes and the rules adopted.
Last updated: 2026-12-29

## 2026-12-29: Killed analysis run caused later crashes
- What happened: after a timeout killed a Python analysis, every re-run crashed.
- Why: the kill appears to have corrupted a compiled cache. Clearing it fixed the crash.
- Takeaway: run long audio jobs one song at a time, inside the time limit. After a kill, clear caches first.

## 2026-12-29: Source separation ran out of memory
- What happened: a vocal separation model was killed in a 4 GB workspace.
- Why: the default runner used too much memory. Small chunks brought the peak to about 1.7 GB.
- Takeaway: process audio in chunks from the start, and set a memory budget before adopting any model.

## 2026-12-29: Automatic tempo and key are not reliable enough to lock in
- What happened: tempo estimates bunched near 136 to 152 BPM, and several songs had near-tied keys.
- Why: generic estimators fall back on typical values when the evidence is weak.
- Takeaway: treat both as suggestions. The user confirms tempo by tapping before bars are drawn.

## 2026-12-29: Ringing strings were counted as new notes
- What happened: a test with 64 plucks came back with 130 notes.
- Why: the model restarts a ringing note whenever another string is plucked.
- Takeaway: a repeated note only counts if its own energy rises (`restrike.ts`). Always test with overlapping notes.

## 2026-12-29: The overtone filter deleted real chord notes
- What happened: strummed chords lost half their notes while single-note tests looked excellent.
- Why: octaves and fifths in a chord look like overtones. Only arpeggios had been tested.
- Takeaway: tune on all five synthetic patterns together, never on one.

## 2026-12-29: Tab-y fought the person for control of the video
- What happened: starting the video from its own play button jumped it back to the tab's position.
- Why: a saved seek was applied on every first play, whoever pressed it.
- Takeaway: when two controls drive one player, record who asked.

## 2026-12-29: A better score hid a worse tab
- What happened: loosening the overtone filter raised the average score, but a few false high notes pulled an open-position song up to fret 19. Every test still passed.
- Why: the tests scored pitches and never looked at frets.
- Takeaway: look at the finished tab after any transcription change. A test now checks that an open-position song stays there.

## 2026-12-29: Two guitars were squeezed onto one neck
- What happened: version 0.1 wrote both guitars of a recording as one part, giving awkward or impossible chords.
- Why: the design assumed one guitar per song and nobody asked.
- Takeaway: ask how many instruments of each kind a recording has before designing around one.

## 2026-12-29: Copying a git folder left it broken
- What happened: git marks its files read-only, so a copy over an older one stopped part way.
- Why: the errors came after most files had been copied and looked minor.
- Takeaway: after any copy, run `git fsck` and compare every tracked file.

## 2026-12-30: The cursor box trailed the cursor by one step
- What happened: publishing version 0.2.0 was blocked by a browser check that had passed locally. The first explanation, a test that looked too early, was wrong, and the first fix did not help.
- Why: the box was placed after the screen updated, so it was briefly on the previous string. The checks had only been run in one browser at one speed.
- Takeaway: record what the app actually did before fixing. Place anything that follows the cursor before the screen updates. Run the browser checks in full Chrome, several times and on one CPU core, before a release.
