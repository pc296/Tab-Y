/** Works out which side of the stereo picture each note came from. */
import { pitchEnergy } from './restrike';
import type { NoteSide, RawNote } from './types';

/** Level difference between the channels that counts as leaning to one side. */
const LEAN_DB = 3;
/** Centered sound this wide is two sources playing the same note, not one in the middle. */
const DOUBLED_DB = -7;
const db = (a: number, b: number) => 10 * Math.log10((a + 1e-12) / (b + 1e-12));

export function sideOf(n: RawNote, l: Float32Array, r: Float32Array, rate: number): NoteSide {
  const len = Math.min(0.4, Math.max(0.08, n.endS - n.startS));
  const pan = db(
    pitchEnergy(l, rate, n.startS, len, n.pitch),
    pitchEnergy(r, rate, n.startS, len, n.pitch),
  );
  if (pan >= LEAN_DB) return 'left';
  if (pan <= -LEAN_DB) return 'right';
  const from = Math.max(0, Math.floor(n.startS * rate));
  const to = Math.min(l.length, Math.ceil((n.startS + len) * rate));
  const mid = new Float32Array(to - from);
  const side = new Float32Array(to - from);
  for (let i = from; i < to; i++) {
    mid[i - from] = l[i]! + r[i]!;
    side[i - from] = l[i]! - r[i]!;
  }
  const width = db(
    pitchEnergy(side, rate, 0, len, n.pitch),
    pitchEnergy(mid, rate, 0, len, n.pitch),
  );
  return width > DOUBLED_DB ? 'both' : 'center';
}

/** One list from two channels. A note heard in both is kept once. */
export function mergeChannels(a: RawNote[], b: RawNote[]): RawNote[] {
  const taken = new Set<number>();
  const byPitch = new Map<number, number[]>();
  b.forEach((n, i) => byPitch.set(n.pitch, [...(byPitch.get(n.pitch) ?? []), i]));
  const out = a.map((n) => {
    const j = (byPitch.get(n.pitch) ?? []).find(
      (i) => !taken.has(i) && Math.abs(b[i]!.startS - n.startS) < 0.06,
    );
    if (j === undefined) return n;
    taken.add(j);
    const m = b[j]!;
    const louder = n.amp >= m.amp ? n : m;
    return { ...louder, endS: Math.max(n.endS, m.endS) };
  });
  return [...out, ...b.filter((_, i) => !taken.has(i))].sort(
    (x, y) => x.startS - y.startS || x.pitch - y.pitch,
  );
}

/** Share of notes that clearly lean left or right. High when two guitars are panned apart. */
export function leanShare(notes: RawNote[]): number {
  if (!notes.length) return 0;
  return notes.filter((n) => n.side === 'left' || n.side === 'right').length / notes.length;
}
