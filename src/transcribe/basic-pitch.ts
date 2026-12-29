/**
 * Note detection with Spotify's Basic Pitch model (Apache-2.0).
 * The windowing and note building below are ported from basic-pitch 0.4.0 so that
 * results match the reference. tests/basic-pitch.test.ts checks this.
 */
import type { RawNote } from './types';

export const MODEL_RATE = 22050;
export const HOP = 256;
const FPS = Math.floor(MODEL_RATE / HOP);
const WINDOW_S = 2;
const WINDOW_SAMPLES = MODEL_RATE * WINDOW_S - HOP;
const WINDOW_FRAMES = FPS * WINDOW_S;
const OVERLAP_FRAMES = 30;
const HOP_SAMPLES = WINDOW_SAMPLES - OVERLAP_FRAMES * HOP;
const PITCHES = 88;
const LOWEST_PITCH = 21;
const MAX_PITCH_IDX = 87;
const ENERGY_TOL = 11;

export interface Activations {
  frames: Float32Array;
  onsets: Float32Array;
  nFrames: number;
}

/** Runs one window: samples in, [note, onset] matrices out, each 172 x 88. */
export type RunWindow = (
  window: Float32Array,
) => Promise<{ note: Float32Array; onset: Float32Array }>;

export async function detectActivations(
  mono: Float32Array,
  run: RunWindow,
  onProgress?: (fraction: number) => void,
  cancelled?: () => boolean,
): Promise<Activations> {
  const pad = (OVERLAP_FRAMES * HOP) / 2;
  const total = mono.length + pad;
  const windows = Math.ceil(total / HOP_SAMPLES);
  const trim = OVERLAP_FRAMES / 2;
  const keep = WINDOW_FRAMES - OVERLAP_FRAMES;
  const nFrames = Math.min(windows * keep, Math.floor(mono.length * (FPS / MODEL_RATE)));
  const frames = new Float32Array(nFrames * PITCHES);
  const onsets = new Float32Array(nFrames * PITCHES);
  for (let w = 0; w < windows; w++) {
    if (cancelled?.()) throw new DOMException('Cancelled', 'AbortError');
    const win = new Float32Array(WINDOW_SAMPLES);
    const start = w * HOP_SAMPLES - pad;
    const from = Math.max(0, start);
    const to = Math.min(mono.length, start + WINDOW_SAMPLES);
    if (to > from) win.set(mono.subarray(from, to), from - start);
    const out = await run(win);
    const at = w * keep;
    const n = Math.min(keep, nFrames - at);
    if (n > 0) {
      frames.set(out.note.subarray(trim * PITCHES, (trim + n) * PITCHES), at * PITCHES);
      onsets.set(out.onset.subarray(trim * PITCHES, (trim + n) * PITCHES), at * PITCHES);
    }
    onProgress?.((w + 1) / windows);
  }
  return { frames, onsets, nFrames };
}

function frameTime(i: number): number {
  const offset = (HOP / MODEL_RATE) * (WINDOW_FRAMES - WINDOW_SAMPLES / HOP) + 0.0018;
  return (i * HOP) / MODEL_RATE - offset * Math.floor(i / WINDOW_FRAMES);
}

export interface NoteOptions {
  onsetThreshold?: number;
  frameThreshold?: number;
  minFrames?: number;
}

export function activationsToNotes(a: Activations, opts: NoteOptions = {}): RawNote[] {
  const onsetT = opts.onsetThreshold ?? 0.5;
  const frameT = opts.frameThreshold ?? 0.3;
  const minLen = opts.minFrames ?? 11;
  const { frames, nFrames: T } = a;
  const F = PITCHES;
  if (T < 3) return [];
  const onsets = inferOnsets(a);
  const left = new Float32Array(frames);
  const out: RawNote[] = [];

  const add = (s: number, e: number, f: number) => {
    let sum = 0;
    for (let i = s; i < e; i++) sum += frames[i * F + f]!;
    out.push({
      startS: frameTime(s),
      endS: frameTime(e),
      pitch: f + LOWEST_PITCH,
      amp: sum / (e - s),
    });
  };
  const wipe = (i: number, f: number) => {
    left[i * F + f] = 0;
    if (f < MAX_PITCH_IDX) left[i * F + f + 1] = 0;
    if (f > 0) left[i * F + f - 1] = 0;
  };

  // Notes with a clear attack, latest first.
  for (let t = T - 2; t >= 1; t--) {
    for (let f = F - 1; f >= 0; f--) {
      const v = onsets[t * F + f]!;
      if (v < onsetT || v <= onsets[(t - 1) * F + f]! || v <= onsets[(t + 1) * F + f]!) continue;
      let i = t + 1;
      let k = 0;
      while (i < T - 1 && k < ENERGY_TOL) {
        k = left[i * F + f]! < frameT ? k + 1 : 0;
        i++;
      }
      i -= k;
      if (i - t <= minLen) continue;
      for (let j = t; j < i; j++) wipe(j, f);
      add(t, i, f);
    }
  }

  // Sustained energy that had no clear attack, strongest first.
  const cand: number[] = [];
  for (let i = 0; i < left.length; i++) if (left[i]! > frameT) cand.push(i);
  cand.sort((x, y) => left[y]! - left[x]! || x - y);
  for (const c of cand) {
    if (left[c]! <= frameT) continue;
    const mid = Math.floor(c / F);
    const f = c % F;
    left[c] = 0;
    let i = mid + 1;
    let k = 0;
    while (i < T - 1 && k < ENERGY_TOL) {
      k = left[i * F + f]! < frameT ? k + 1 : 0;
      wipe(i, f);
      i++;
    }
    const end = i - 1 - k;
    i = mid - 1;
    k = 0;
    while (i > 0 && k < ENERGY_TOL) {
      k = left[i * F + f]! < frameT ? k + 1 : 0;
      wipe(i, f);
      i--;
    }
    const start = i + 1 + k;
    if (end - start <= minLen) continue;
    add(start, end, f);
  }
  return out.sort((x, y) => x.startS - y.startS || x.pitch - y.pitch);
}

/** Adds attacks implied by sudden jumps in note energy. */
function inferOnsets({ frames, onsets, nFrames: T }: Activations): Float32Array {
  const F = PITCHES;
  const diff = new Float32Array(frames.length);
  let maxDiff = 0;
  let maxOnset = 0;
  for (let i = 0; i < onsets.length; i++) if (onsets[i]! > maxOnset) maxOnset = onsets[i]!;
  for (let i = 2 * F; i < T * F; i++) {
    const d = Math.max(0, Math.min(frames[i]! - frames[i - F]!, frames[i]! - frames[i - 2 * F]!));
    diff[i] = d;
    if (d > maxDiff) maxDiff = d;
  }
  const out = new Float32Array(onsets);
  if (maxDiff === 0) return out;
  for (let i = 0; i < out.length; i++) out[i] = Math.max(out[i]!, (maxOnset * diff[i]!) / maxDiff);
  return out;
}
