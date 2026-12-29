import type { RawNote } from './types';

/** Energy near a pitch and its first overtones in a short window. */
export function pitchEnergy(
  x: Float32Array,
  rate: number,
  atS: number,
  lenS: number,
  pitch: number,
): number {
  const from = Math.max(0, Math.round(atS * rate));
  const n = Math.min(Math.round(lenS * rate), x.length - from);
  if (n < 64) return 0;
  const f0 = 440 * Math.pow(2, (pitch - 69) / 12);
  let total = 0;
  for (let h = 1; h <= 3; h++) {
    const w = (2 * Math.PI * f0 * h) / rate;
    if (w > Math.PI * 0.9) break;
    const c = 2 * Math.cos(w);
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < n; i++) {
      const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
      const s0 = x[from + i]! * hann + c * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    total += s1 * s1 + s2 * s2 - c * s1 * s2;
  }
  return total / (n * n);
}

const GAP_S = 0.09;
const WINDOW_S = 0.09;
/** Rise in energy that counts as a new pluck. 1.3 is about 1 dB. */
export const RESTRIKE_RISE = 1.3;

/**
 * The model often restarts a ringing note when another string is plucked.
 * Join such pairs unless the note itself got louder.
 */
export function joinRingingNotes(
  notes: RawNote[],
  mono: Float32Array,
  rate: number,
  rise = RESTRIKE_RISE,
): RawNote[] {
  const out: RawNote[] = [];
  const last = new Map<number, RawNote>();
  for (const n of [...notes].sort((a, b) => a.startS - b.startS)) {
    const prev = last.get(n.pitch);
    if (prev && n.startS - prev.endS < GAP_S && n.startS > prev.startS) {
      const before = pitchEnergy(mono, rate, n.startS - WINDOW_S - 0.015, WINDOW_S, n.pitch);
      const after = pitchEnergy(mono, rate, n.startS + 0.015, WINDOW_S, n.pitch);
      if (after < before * rise) {
        prev.endS = Math.max(prev.endS, n.endS);
        continue;
      }
    }
    const copy = { ...n };
    out.push(copy);
    last.set(n.pitch, copy);
  }
  return out;
}
