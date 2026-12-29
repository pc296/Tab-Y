/** Plucked-string test audio (Karplus-Strong) with a known answer. */
export interface Pluck {
  t: number;
  dur: number;
  pitch: number;
}
export function renderPlucks(plucks: Pluck[], seconds: number, rate = 22050): Float32Array {
  const out = new Float32Array(Math.ceil(seconds * rate));
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  for (const p of plucks) {
    const f = 440 * Math.pow(2, (p.pitch - 69) / 12);
    const N = rate / f - 0.5;
    const n = Math.floor(N);
    const frac = N - n;
    const buf = Float32Array.from({ length: n + 2 }, rnd);
    for (let k = 0; k < 2; k++)
      for (let i = 1; i < buf.length; i++) buf[i] = (buf[i]! + buf[i - 1]!) / 2;
    const len = Math.floor(p.dur * rate);
    const start = Math.floor(p.t * rate);
    const line = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      if (i < n + 2) line[i] = buf[i]!;
      else {
        const a = line[i - n]! * (1 - frac) + line[i - n - 1]! * frac;
        const b = line[i - n - 1]! * (1 - frac) + (line[i - n - 2] ?? 0) * frac;
        line[i] = 0.997 * 0.5 * (a + b);
      }
      const fade = Math.min(1, (len - i) / (0.02 * rate));
      if (start + i < out.length) out[start + i]! += line[i]! * fade * 0.5;
    }
  }
  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  if (peak) for (let i = 0; i < out.length; i++) out[i]! *= 0.8 / peak;
  return out;
}

/** G, Em, C, D arpeggios in open position, eighth notes at 100 BPM. */
export function arpeggioSong(bpm = 100, startS = 0.4): Pluck[] {
  const shapes = [
    [43, 50, 55, 59, 55, 50, 59, 55],
    [40, 52, 55, 59, 55, 52, 59, 55],
    [48, 52, 55, 60, 55, 52, 60, 55],
    [50, 57, 62, 66, 62, 57, 66, 62],
  ];
  const e = 30 / bpm;
  return [...shapes, ...shapes].flatMap((bar, b) =>
    bar.map((pitch, i) => ({ t: startS + (b * 8 + i) * e, dur: e * 1.6, pitch })),
  );
}
