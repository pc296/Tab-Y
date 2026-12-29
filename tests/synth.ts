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

/**
 * Two guitars panned apart, with a centered sound in the middle like a singer or bass.
 * `spread` is how far apart: 1 is hard left and right, 0 is the same place.
 */
export function twoGuitars(spread: number, withCenter = true) {
  const e = 0.3;
  const picks = [
    [48, 52, 55, 60, 55, 52, 60, 55],
    [45, 52, 57, 60, 57, 52, 60, 57],
    [50, 57, 62, 66, 62, 57, 66, 62],
    [43, 50, 55, 59, 55, 50, 59, 55],
  ];
  const lead = [
    [67, 64, 60, 64],
    [69, 64, 60, 64],
    [69, 66, 62, 66],
    [67, 62, 59, 62],
  ];
  const left = picks.flatMap((b, i) =>
    b.map((pitch, k): Pluck => ({ t: 0.4 + (i * 8 + k) * e, dur: e * 1.3, pitch })),
  );
  const right = lead.flatMap((b, i) =>
    b.map((pitch, k): Pluck => ({ t: 0.4 + (i * 8 + k * 2) * e, dur: e * 1.8, pitch })),
  );
  const mid = [53, 53, 54, 53].map((pitch, i): Pluck => ({
    t: 0.4 + i * 8 * e + 3 * e,
    dur: 1.2,
    pitch,
  }));
  const len = 0.4 + 32 * e + 0.8;
  const [a, b, c] = [renderPlucks(left, len), renderPlucks(right, len), renderPlucks(mid, len)];
  const near = (1 + spread) / 2;
  const far = (1 - spread) / 2;
  const mix = (x: number, y: number) =>
    Float32Array.from(a, (_, i) => (a[i]! * x + b[i]! * y + (withCenter ? c[i]! * 0.4 : 0)) * 0.6);
  return { left, right, mid, l: mix(near, far), r: mix(far, near) };
}
