import type { Focus } from './types';

/** How far apart left and right are, in dB relative to the mix. Below about -25 is mono. */
export function stereoWidthDb(l: Float32Array, r: Float32Array): number {
  let mid = 0;
  let side = 0;
  for (let i = 0; i < l.length; i++) {
    mid += ((l[i]! + r[i]!) / 2) ** 2;
    side += ((l[i]! - r[i]!) / 2) ** 2;
  }
  if (side === 0) return -120;
  return 10 * Math.log10(side / (mid || 1e-12));
}

/** Pick the part of the stereo picture to transcribe. "sides" removes whatever is centered. */
export function applyFocus(channels: Float32Array[], focus: Focus): Float32Array {
  const l = channels[0]!;
  const r = channels[1] ?? l;
  if (channels.length < 2 || focus === 'left') return new Float32Array(l);
  if (focus === 'right') return new Float32Array(r);
  const out = new Float32Array(l.length);
  const sign = focus === 'sides' ? -1 : 1;
  for (let i = 0; i < out.length; i++) out[i] = (l[i]! + sign * r[i]!) / 2;
  if (focus === 'sides') {
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    if (peak > 0) for (let i = 0; i < out.length; i++) out[i] = (out[i]! * 0.9) / peak;
  }
  return out;
}
