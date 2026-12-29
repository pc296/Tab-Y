import { describe, expect, it } from 'vitest';
import * as ed from '../src/editor/commands';
import {
  createScore,
  noteAt,
  notePitch,
  validateScore,
  type Position,
  type TabScore,
} from '../src/domain/score';
import { TUNINGS } from '../src/domain/tuning';

const at = (bar: number, beat: number, string: number): Position => ({ bar, beat, string });
const ok = (r: ed.EditResult): TabScore => {
  if (!r.ok) throw new Error(r.reason);
  expect(validateScore(r.score)).toEqual([]);
  return r.score;
};
const q = { value: 4, dots: 0 } as const;

describe('editing', () => {
  it('never changes the score it was given', () => {
    const s = createScore();
    const before = JSON.stringify(s);
    ed.setFret(s, at(0, 0, 1), 3);
    ed.setDuration(s, at(0, 0, 1), q);
    ed.deleteBar(s, 0);
    expect(JSON.stringify(s)).toBe(before);
  });
  it('keeps the bar full when a beat gets shorter or longer', () => {
    let s = ok(ed.setDuration(createScore(), at(0, 0, 1), q));
    expect(s.bars[0]!.beats.length).toBeGreaterThan(1);
    s = ok(ed.setDuration(s, at(0, 0, 1), { value: 2, dots: 1 }));
    expect(s.bars[0]!.beats).toHaveLength(2);
    expect(ed.setDuration(s, at(0, 1, 1), { value: 1, dots: 0 }).ok).toBe(false);
  });
  it('writes a triplet and leaves room for the other two notes', () => {
    let s = ok(ed.setDuration(createScore(), at(0, 0, 1), q));
    s = ok(ed.setDuration(s, at(0, 0, 1), { value: 8, dots: 0, tuplet: 3 }));
    expect(s.bars[0]!.beats[0]!.tuplet).toBe(3);
  });
  it('moves a note to another string at the same pitch, held part included', () => {
    let s = ok(ed.setDuration(createScore(), at(0, 0, 1), { value: 2, dots: 0 }));
    s = ok(ed.setFret(s, at(0, 0, 1), 5));
    s = ok(ed.toggleTie(s, at(0, 1, 1)));
    const pitch = notePitch(s, noteAt(s, at(0, 0, 1))!);
    s = ok(ed.moveToString(s, at(0, 0, 1), 1));
    expect(notePitch(s, noteAt(s, at(0, 0, 2))!)).toBe(pitch);
    expect(noteAt(s, at(0, 1, 2))).toMatchObject({ tie: true, fret: 10 });
    expect(noteAt(s, at(0, 1, 1))).toBeUndefined();
  });
  it('explains moves that cannot be done', () => {
    const s = ok(ed.setFret(createScore(), at(0, 0, 6), 0));
    expect(ed.moveToString(s, at(0, 0, 6), 1)).toMatchObject({ ok: false });
    expect(ed.moveToString(s, at(0, 0, 6), -1)).toMatchObject({ ok: false });
    expect(ed.setFret(s, at(0, 0, 1), 99)).toMatchObject({ ok: false });
  });
  it('moves a note across a bar line', () => {
    const s = ok(ed.setFret(createScore(), at(0, 0, 3), 7));
    const r = ed.moveInTime(s, at(0, 0, 3), 1);
    expect(noteAt(ok(r), at(1, 0, 3))!.fret).toBe(7);
  });
  it('changes the time signature and keeps what fits', () => {
    let s = ok(ed.setDuration(createScore(), at(0, 0, 1), q));
    s = ok(ed.setFret(s, at(0, 0, 1), 2));
    s = ok(ed.setTimeSignature(s, 0, [3, 4]));
    expect(s.bars.every((b) => b.timeSig[0] === 3)).toBe(true);
    expect(noteAt(s, at(0, 0, 1))!.fret).toBe(2);
  });
});

describe('retuning', () => {
  const eb = TUNINGS.find((t) => t.id === 'eb')!.pitches;
  it('keeps the sound by moving frets', () => {
    let s = ok(ed.setFret(createScore(), at(0, 0, 5), 3));
    s = ok(ed.setFret(s, at(0, 0, 2), 1));
    const pitches = (x: TabScore) => x.bars[0]!.beats[0]!.notes.map((n) => notePitch(x, n)).sort();
    const r = ed.retune(s, eb, 0, 'keepPitch');
    expect(pitches(ok(r))).toEqual(pitches(s));
    expect(r.dropped).toBe(0);
  });
  it('keeps the numbers and lowers the sound', () => {
    const s = ok(ed.setFret(createScore(), at(0, 0, 5), 3));
    const r = ok(ed.retune(s, eb, 0, 'keepFrets'));
    expect(noteAt(r, at(0, 0, 5))!.fret).toBe(3);
    expect(notePitch(r, noteAt(r, at(0, 0, 5))!)).toBe(47);
  });
  it('reports notes the new tuning cannot reach', () => {
    const s = ok(ed.setFret(createScore(), at(0, 0, 6), 0));
    expect(ed.retune(s, TUNINGS[0]!.pitches, 3, 'keepPitch').dropped).toBe(1);
  });
});

it('steps through unsure notes and clears them once checked', () => {
  const s = createScore();
  for (const b of [1, 3])
    s.bars[b]!.beats[0]!.notes = [{ string: 2, fret: 1, confidence: 0.3, origin: 'model' }];
  const first = ed.nextUnsure(s, null, 0.5)!;
  expect(first.bar).toBe(1);
  expect(ed.nextUnsure(s, first, 0.5)!.bar).toBe(3);
  const checked = ok(ed.confirmBeat(s, first));
  expect(ed.nextUnsure(checked, null, 0.5)!.bar).toBe(3);
});
