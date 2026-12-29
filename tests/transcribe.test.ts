import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { assignFingering } from '../src/fingering/assign';
import { STANDARD, TUNINGS } from '../src/domain/tuning';
import { createScore, notePitch, validateScore } from '../src/domain/score';
import { guessTuning } from '../src/transcribe/tuning-guess';
import { layoutDraft } from '../src/transcribe/layout';
import { hear } from '../src/transcribe/hear';
import { openModel } from '../src/transcribe/session';
import { tempoCandidates, trackBeats } from '../src/transcribe/beats';
import { applyFocus, stereoWidthDb } from '../src/transcribe/focus';
import { cleanNotes } from '../src/transcribe/clean';
import type { DraftSettings, Hearing, RawNote } from '../src/transcribe/types';
import { arpeggioSong, renderPlucks } from './synth';

const settings: DraftSettings = {
  tempoBpm: 100,
  timeSig: [4, 4],
  beatShift: 0,
  grid: 'sixteenth',
  sensitivity: 0.5,
  tuning: STANDARD,
  capo: 0,
};

describe('fingering', () => {
  const shape = (pitches: number[]) =>
    assignFingering([pitches.map((pitch) => ({ pitch, weight: 1 }))], STANDARD)[0]!
      .map((p) => `${p!.string}:${p!.fret}`)
      .sort();
  it('finds familiar open chords', () => {
    expect(shape([40, 47, 52, 55, 59, 64])).toEqual(['1:0', '2:0', '3:0', '4:2', '5:2', '6:0']);
    expect(shape([48, 52, 55, 60, 64])).toEqual(['1:0', '2:1', '3:0', '4:2', '5:3']);
  });
  it('stays in one position for a run', () => {
    // A minor pentatonic from the fifth fret, a shape every guitarist knows.
    const run = [57, 60, 62, 64, 67, 69, 72, 69, 67, 64].map((pitch) => [{ pitch, weight: 1 }]);
    const frets = assignFingering(
      [[45, 52, 57, 60, 64, 69].map((pitch) => ({ pitch, weight: 1 })), ...run],
      STANDARD,
    )
      .slice(1)
      .map((c) => c[0]!.fret)
      .filter((f) => f > 0);
    expect(Math.max(...frets) - Math.min(...frets)).toBeLessThanOrEqual(5);
  });
  it('drops the weakest note of an impossible chord and keeps the rest', () => {
    const r = assignFingering(
      [
        [
          { pitch: 41, weight: 0.9 },
          { pitch: 42, weight: 0.2 },
          { pitch: 48, weight: 0.9 },
        ],
      ],
      STANDARD,
    )[0]!;
    expect(r[1]).toBeNull();
    expect(r[0]).not.toBeNull();
    expect(r[2]).not.toBeNull();
  });
  it('gives up on a pitch no string has', () => {
    expect(assignFingering([[{ pitch: 20, weight: 1 }]], STANDARD)).toEqual([[null]]);
  });
});

describe('beats', () => {
  it('follows a player who speeds up', () => {
    const rate = 22050 / 256;
    const env = new Float32Array(Math.round(60 * rate));
    const real: number[] = [];
    for (let t = 0.5, step = 0.6; t < 58; t += step, step *= 0.9985) {
      real.push(t);
      env[Math.round(t * rate)] = 5;
    }
    const got = trackBeats(env, rate, 105);
    const found = real.filter((r) => got.some((g) => Math.abs(g - r) < 0.04));
    expect(found.length / real.length).toBeGreaterThan(0.95);
    expect(tempoCandidates(env, rate).some((b) => Math.abs(b - 105) < 12)).toBe(true);
  });
});

describe('stereo focus', () => {
  it('cancels what is centered', () => {
    const c = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 5));
    const g = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 3) / 2);
    const l = c.map((v, i) => v + g[i]!);
    const r = c.map((v, i) => v - g[i]!);
    const out = applyFocus([l, r], 'sides');
    const k = out[100]! / g[100]!;
    out.forEach((v, i) => expect(v).toBeCloseTo(g[i]! * k, 4));
    expect(stereoWidthDb(c, c)).toBeLessThan(-100);
  });
});

it('removes overtones and notes below the lowest string', () => {
  const n = (pitch: number, amp: number): RawNote => ({ startS: 1, endS: 2, pitch, amp });
  expect(
    cleanNotes([n(28, 0.9), n(45, 0.9), n(57, 0.4), n(61, 0.8)], STANDARD, 0, 0.5).map(
      (x) => x.pitch,
    ),
  ).toEqual([45, 61]);
});

it('tells standard from E flat tuning by the open strings', () => {
  const eb = TUNINGS.find((t) => t.id === 'eb')!.pitches;
  const play = (ps: number[]): RawNote[] =>
    ps.flatMap((p, i) =>
      [0, 0, 3].map((f) => ({ startS: i, endS: i + 1, pitch: p + f, amp: 0.7 })),
    );
  expect(guessTuning(play(eb)).preset.id).toBe('eb');
  expect(guessTuning(play(STANDARD)).preset.id).toBe('standard');
  expect(guessTuning([]).clear).toBe(false);
});

describe('from audio to tab', () => {
  let h: Hearing;
  const song = arpeggioSong();
  beforeAll(async () => {
    const run = await openModel(new Uint8Array(readFileSync('public/models/basic-pitch.onnx')));
    h = await hear([renderPlucks(song, 20.4)], 'mix', run);
  });
  it('writes the right pitches on the right beats', () => {
    const { score, sync } = layoutDraft(h, settings, { title: 'T', artist: '' });
    expect(validateScore(score)).toEqual([]);
    expect(Math.abs(score.tempoBpm - 100)).toBeLessThanOrEqual(2);
    const struck = score.bars.flatMap((b) =>
      b.beats.flatMap((x) => x.notes.filter((n) => !n.tie).map((n) => notePitch(score, n))),
    );
    const want = song.map((p) => p.pitch);
    const pool = [...struck];
    const hits = want.filter((p) => {
      const i = pool.indexOf(p);
      if (i >= 0) pool.splice(i, 1);
      return i >= 0;
    });
    expect(hits.length / want.length).toBeGreaterThan(0.9);
    expect(pool.length / want.length).toBeLessThan(0.45);
    sync.slice(1).forEach((p, i) => expect(p.timeMs - sync[i]!.timeMs).toBeGreaterThan(1500));
  });
  it('keeps an open-position song in open position', () => {
    const { score } = layoutDraft(h, settings, { title: '', artist: '' });
    const frets = score.bars.flatMap((b) => b.beats.flatMap((x) => x.notes.map((n) => n.fret)));
    expect(Math.max(...frets)).toBeLessThanOrEqual(5);
  });
  it('starts with music, not an empty bar', () => {
    const { score, sync } = layoutDraft(h, settings, { title: '', artist: '' });
    expect(score.bars[0]!.beats.some((b) => b.notes.length)).toBe(true);
    // The first pluck is 0.4 s in. Bar 1 may start up to a bar earlier when there is a pickup.
    expect(sync[0]!.timeMs).toBeLessThan(500);
    expect(sync[0]!.timeMs).toBeGreaterThan(-2000);
  });
  it('gives a valid tab for every meter, grid, shift and tuning', () => {
    for (const timeSig of [
      [4, 4],
      [3, 4],
      [2, 4],
      [6, 8],
      [12, 8],
      [5, 4],
    ] as [number, number][])
      for (const grid of ['sixteenth', 'eighth', 'triplet'] as const)
        for (const beatShift of [0, 1, 3])
          for (const t of TUNINGS) {
            const { score } = layoutDraft(
              h,
              { ...settings, timeSig, grid, beatShift, tuning: t.pitches },
              { title: '', artist: '' },
            );
            expect(validateScore(score), `${timeSig} ${grid} ${beatShift} ${t.id}`).toEqual([]);
          }
  });
  it('copes with silence', () => {
    const quiet: Hearing = { ...h, notes: [], envelope: new Float32Array(1000) };
    expect(validateScore(layoutDraft(quiet, settings, { title: '', artist: '' }).score)).toEqual(
      [],
    );
    expect(createScore()).toBeTruthy();
  });
});
