import { describe, expect, it } from 'vitest';
import { beatStartTicks, notePitch, splitTicks, type Bar, type TabNote } from '../src/domain/score';
import { createSong, partScore, validateSong, type Song } from '../src/domain/song';
import { TUNINGS } from '../src/domain/tuning';
import * as sed from '../src/editor/song-commands';

const ok = (r: sed.SongEdit): Song => {
  if (!r.ok) throw new Error(r.reason);
  expect(validateSong(r.song)).toEqual([]);
  return r.song;
};

/** Repeatable random numbers, so a failure can be replayed. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomBar(rnd: () => number): Bar {
  const cuts = new Set([0, 3840]);
  for (let i = 0; i < 6; i++) cuts.add(Math.floor(rnd() * 16) * 240);
  if (rnd() < 0.3) [320, 640].forEach((t) => cuts.add(t));
  const at = [...cuts].sort((a, b) => a - b);
  return {
    timeSig: [4, 4],
    beats: at.slice(1).flatMap((end, i) =>
      splitTicks(end - at[i]!)!.map((d) => ({
        ...d,
        notes: [1, 2, 3, 4, 5, 6]
          .filter(() => rnd() < 0.25)
          .map((string): TabNote => ({ string, fret: Math.floor(rnd() * 9), origin: 'model' })),
      })),
    ),
  };
}

/** Every struck note as bar, moment and pitch. */
function strikes(song: Song): string[] {
  return song.parts
    .flatMap((_, i) => {
      const s = partScore(song, i);
      return s.bars.flatMap((b, bar) =>
        b.beats.flatMap((x, k) =>
          x.notes
            .filter((n) => !n.tie)
            .map((n) => `${bar} ${beatStartTicks(b, k)} ${notePitch(s, n)}`),
        ),
      );
    })
    .sort();
}

describe('moving notes between guitars', () => {
  it('never loses, adds or changes a note, whatever is moved', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const rnd = random(seed);
      const base = createSong({ barCount: 3 });
      let song = ok(
        sed.addPart({
          ...base,
          parts: [{ ...base.parts[0]!, bars: [0, 1, 2].map(() => randomBar(rnd)) }],
        }),
      );
      if (seed % 3 === 0) song.parts[1]!.tuning = TUNINGS[1]!.pitches;
      expect(validateSong(song)).toEqual([]);
      const before = strikes(song);
      for (let step = 0; step < 8; step++) {
        const part = rnd() < 0.6 ? 0 : 1;
        const from = Math.floor(rnd() * 3);
        const picks = sed.barPicks(song, part, from, Math.min(2, from + Math.floor(rnd() * 2)));
        const r = sed.moveNotes(song, part, rnd() < 0.5 ? picks : picks.filter(() => rnd() < 0.3));
        if (r.ok) song = ok(r);
        expect(strikes(song), `seed ${seed} step ${step}`).toEqual(before);
      }
    }
  });
  it('moves a held note whole', () => {
    const song = ok(sed.addPart(createSong({ barCount: 2 })));
    const n: TabNote = { string: 2, fret: 3, origin: 'human' };
    song.parts[0]!.bars[0]!.beats[0]!.notes = [n];
    song.parts[0]!.bars[1]!.beats[0]!.notes = [{ ...n, tie: true }];
    const out = ok(sed.moveNotes(song, 0, [{ bar: 0, beat: 0, string: 2 }]));
    expect(out.parts[1]!.bars[1]!.beats[0]!.notes[0]).toMatchObject({
      string: 2,
      fret: 3,
      tie: true,
    });
    expect(out.parts[0]!.bars.every((b) => b.beats.every((x) => !x.notes.length))).toBe(true);
  });
  it('says why when it cannot', () => {
    const one = createSong();
    expect(sed.moveNotes(one, 0, [])).toMatchObject({
      ok: false,
      reason: 'Add a second guitar first.',
    });
    expect(sed.moveNotes(ok(sed.addPart(one)), 0, [{ bar: 0, beat: 0, string: 1 }])).toMatchObject({
      ok: false,
    });
  });
});

describe('both guitars', () => {
  const song = ok(sed.addPart(createSong({ barCount: 3 })));
  it('stay in step when bars change', () => {
    expect(ok(sed.insertBarAll(song, 1, 1)).parts.map((p) => p.bars.length)).toEqual([4, 4]);
    expect(ok(sed.deleteBarAll(song, 0, 1)).parts.map((p) => p.bars.length)).toEqual([2, 2]);
    const waltz = ok(sed.setTimeSignatureAll(song, 1, [3, 4]));
    expect(waltz.parts.map((p) => p.bars[1]!.timeSig)).toEqual([
      [3, 4],
      [3, 4],
    ]);
  });
  it('are rejected when their bars do not match', () => {
    const bad = structuredClone(song);
    bad.parts[1]!.bars.pop();
    expect(validateSong(bad)[0]).toContain('different bars');
  });
  it('can be swapped and removed', () => {
    const s = structuredClone(song);
    s.parts[0]!.bars[0]!.beats[0]!.notes = [{ string: 1, fret: 5, origin: 'human' }];
    const swapped = ok(sed.swapParts(s));
    expect(swapped.parts[1]!.bars[0]!.beats[0]!.notes).toHaveLength(1);
    expect(swapped.parts[0]!.name).toBe('Guitar 1');
    expect(ok(sed.removePart(swapped, 0)).parts).toHaveLength(1);
  });
  it('are searched together for unsure notes', () => {
    const s = structuredClone(song);
    const n: TabNote = { string: 3, fret: 2, confidence: 0.2, origin: 'model' };
    s.parts[1]!.bars[0]!.beats[0]!.notes = [n];
    s.parts[0]!.bars[1]!.beats[0]!.notes = [n];
    const a = sed.nextUnsureIn(s, null, 0.4, [0, 1])!;
    expect([a.part, a.bar]).toEqual([1, 0]);
    const b = sed.nextUnsureIn(s, a, 0.4, [0, 1])!;
    expect([b.part, b.bar]).toEqual([0, 1]);
    expect(sed.nextUnsureIn(s, null, 0.4, [0])!.bar).toBe(1);
  });
});
