import { describe, expect, it } from 'vitest';
import {
  barTicks,
  createScore,
  durationTicks,
  normalizeTies,
  notePitch,
  splitTicks,
  validateScore,
} from '../src/domain/score';
import { barTimeMs, putSync, shiftSyncBars, tidySync } from '../src/domain/sync';
import { songFromScores } from '../src/domain/song';
import { toAscii } from '../src/domain/ascii';
import { setFret } from '../src/editor/commands';

describe('durations', () => {
  it('splits every sixteenth-note length into written values that add up', () => {
    for (let s = 1; s <= 32; s++) {
      const parts = splitTicks(s * 240)!;
      expect(parts.reduce((t, d) => t + durationTicks(d), 0)).toBe(s * 240);
    }
  });
  it('handles triplet leftovers and refuses what cannot be written', () => {
    expect(splitTicks(320)).toEqual([{ value: 8, dots: 0, tuplet: 3 }]);
    expect(splitTicks(7)).toBeNull();
  });
  it('makes full bars in odd meters', () => {
    for (const sig of [
      [7, 8],
      [6, 8],
      [5, 4],
      [3, 4],
    ] as [number, number][]) {
      const s = createScore({
        bars: [
          { timeSig: sig, beats: splitTicks(barTicks(sig))!.map((d) => ({ ...d, notes: [] })) },
        ],
      });
      expect(validateScore(s)).toEqual([]);
    }
  });
});

describe('validation', () => {
  it('rejects damaged data with a reason', () => {
    expect(validateScore(null)).not.toEqual([]);
    expect(validateScore({ ...createScore(), schemaVersion: 99 })[0]).toContain('version');
    const s = createScore();
    s.bars[0]!.beats.push({ value: 4, dots: 0, notes: [] });
    expect(validateScore(s)[0]).toContain('wrong length');
    const t = createScore();
    t.bars[0]!.beats[0]!.notes = [{ string: 9, fret: 1, origin: 'human' }];
    expect(validateScore(t)[0]).toContain('string');
  });
  it('drops a tie that lost its start and follows a changed fret', () => {
    const s = createScore({
      bars: [
        {
          timeSig: [2, 4],
          beats: [
            { value: 4, dots: 0, notes: [{ string: 1, fret: 5, origin: 'human' }] },
            {
              value: 4,
              dots: 0,
              notes: [
                { string: 1, fret: 3, tie: true, origin: 'human' },
                { string: 2, fret: 1, tie: true, origin: 'human' },
              ],
            },
          ],
        },
      ],
    });
    normalizeTies(s);
    expect(s.bars[0]!.beats[1]!.notes[0]).toMatchObject({ fret: 5, tie: true });
    expect(s.bars[0]!.beats[1]!.notes[1]!.tie).toBeUndefined();
  });
});

it('reads pitch from tuning, capo and fret', () => {
  expect(
    notePitch(
      { tuning: [63, 58, 54, 49, 44, 39], capo: 1 },
      { string: 6, fret: 0, origin: 'human' },
    ),
  ).toBe(40);
});

describe('sync points', () => {
  it('stay in order and let a new tap win', () => {
    const p = [
      { bar: 0, timeMs: 0 },
      { bar: 4, timeMs: 8000 },
      { bar: 8, timeMs: 16000 },
    ];
    expect(putSync(p, { bar: 2, timeMs: 9000 })).toEqual([
      { bar: 0, timeMs: 0 },
      { bar: 2, timeMs: 9000 },
      { bar: 8, timeMs: 16000 },
    ]);
    expect(
      tidySync([
        { bar: 1, timeMs: 5 },
        { bar: 0, timeMs: 9 },
      ]),
    ).toEqual([{ bar: 0, timeMs: 9 }]);
  });
  it('fills in between and beyond points', () => {
    const p = [
      { bar: 2, timeMs: 4000 },
      { bar: 4, timeMs: 9000 },
    ];
    expect(barTimeMs(p, 3, 2000)).toBe(6500);
    expect(barTimeMs(p, 0, 2000)).toBe(0);
    expect(barTimeMs(p, 5, 2000)).toBe(11000);
    expect(barTimeMs([], 1, 2000)).toBeNull();
  });
  it('follow bars that are added and removed', () => {
    const p = [
      { bar: 0, timeMs: 0 },
      { bar: 1, timeMs: 10 },
      { bar: 2, timeMs: 20 },
    ];
    expect(shiftSyncBars(p, 1, 1).map((x) => x.bar)).toEqual([0, 2, 3]);
    expect(shiftSyncBars(p, 1, -1)).toEqual([
      { bar: 0, timeMs: 0 },
      { bar: 1, timeMs: 20 },
    ]);
  });
});

it('writes text tab with one aligned row per string', () => {
  const r = setFret(createScore({ barCount: 2 }), { bar: 0, beat: 0, string: 2 }, 12);
  const rows = toAscii(songFromScores([r.ok ? r.score : createScore()]))
    .split('\n')
    .filter((l) => l.includes('|'));
  expect(rows).toHaveLength(6);
  expect(new Set(rows.map((x) => x.length)).size).toBe(1);
  expect(rows[1]).toContain('12');
});
