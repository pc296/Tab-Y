/** Attack envelope, tempo estimate and beat tracking (dynamic programming, after Ellis 2007). */
const FFT = 1024;
export const ENVELOPE_HOP = 256;

function fftMag(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const t = re[i]!;
      re[i] = re[j]!;
      re[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k);
      const wi = Math.sin(ang * k);
      for (let i = k; i < n; i += len) {
        const j = i + len / 2;
        const xr = re[j]! * wr - im[j]! * wi;
        const xi = re[j]! * wi + im[j]! * wr;
        re[j] = re[i]! - xr;
        im[j] = im[i]! - xi;
        re[i] = re[i]! + xr;
        im[i] = im[i]! + xi;
      }
    }
  }
}

export function attackEnvelope(mono: Float32Array, rate: number): Float32Array {
  const T = Math.max(1, Math.floor(mono.length / ENVELOPE_HOP));
  const BANDS = 32;
  const edges = Array.from({ length: BANDS + 1 }, (_, i) =>
    Math.round((60 * Math.pow(9000 / 60, i / BANDS) * FFT) / rate),
  );
  const win = Float32Array.from(
    { length: FFT },
    (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT),
  );
  let prev = new Float32Array(BANDS);
  let cur = new Float32Array(BANDS);
  const env = new Float32Array(T);
  const re = new Float32Array(FFT);
  const im = new Float32Array(FFT);
  for (let t = 0; t < T; t++) {
    const at = t * ENVELOPE_HOP - FFT / 2;
    for (let i = 0; i < FFT; i++) re[i] = (mono[at + i] ?? 0) * win[i]!;
    im.fill(0);
    fftMag(re, im);
    let flux = 0;
    for (let b = 0; b < BANDS; b++) {
      let e = 0;
      const lo = edges[b]!;
      const hi = Math.max(lo + 1, edges[b + 1]!);
      for (let k = lo; k < hi; k++) e += re[k]! ** 2 + im[k]! ** 2;
      cur[b] = Math.log10(1e-4 + e / (hi - lo));
      if (t > 0) flux += Math.max(0, cur[b]! - prev[b]!);
    }
    env[t] = flux / BANDS;
    [prev, cur] = [cur, prev];
  }
  // Remove the slow drift so quiet and loud passages count alike.
  const half = Math.round(rate / ENVELOPE_HOP / 2);
  const out = new Float32Array(T);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < Math.min(half, T); i++) {
    sum += env[i]!;
    count++;
  }
  for (let t = 0; t < T; t++) {
    if (t + half < T) {
      sum += env[t + half]!;
      count++;
    }
    if (t - half - 1 >= 0) {
      sum -= env[t - half - 1]!;
      count--;
    }
    out[t] = Math.max(0, env[t]! - sum / count);
  }
  let sq = 0;
  for (const v of out) sq += v * v;
  const sd = Math.sqrt(sq / T) || 1;
  for (let t = 0; t < T; t++) out[t] = out[t]! / sd;
  return out;
}

/** Likely tempos, best first. Recordings often support several, so the user picks. */
export function tempoCandidates(env: Float32Array, envRate: number, count = 4): number[] {
  const ac = (lag: number) => {
    let s = 0;
    const lo = Math.floor(lag);
    const f = lag - lo;
    for (let i = lo + 1; i < env.length; i++)
      s += env[i]! * (env[i - lo]! * (1 - f) + env[i - lo - 1]! * f);
    return s / Math.max(1, env.length - lag);
  };
  const scored: { bpm: number; s: number }[] = [];
  for (let bpm = 50; bpm <= 200; bpm += 0.5) {
    const lag = (60 * envRate) / bpm;
    if (lag * 4 >= env.length) continue;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 105) / 0.7) ** 2);
    scored.push({ bpm, s: (ac(lag) + 0.5 * ac(lag * 2) + 0.25 * ac(lag * 4)) * prior });
  }
  const peaks = scored
    .filter((p, i) => p.s >= (scored[i - 1]?.s ?? 0) && p.s >= (scored[i + 1]?.s ?? 0))
    .sort((a, b) => b.s - a.s);
  const out: number[] = [];
  for (const p of peaks) {
    if (out.every((o) => Math.abs(Math.log2(o / p.bpm)) > 0.08)) out.push(p.bpm);
    if (out.length === count) break;
  }
  return out.length ? out : [100];
}

export function estimateTempo(env: Float32Array, envRate: number): number {
  return tempoCandidates(env, envRate, 1)[0]!;
}

/** Beat times in seconds, close to the given tempo but free to drift with the player. */
export function trackBeats(env: Float32Array, envRate: number, bpm: number): number[] {
  const period = (60 * envRate) / bpm;
  const T = env.length;
  if (T < period * 2) return [0, period / envRate];
  const w = Math.max(1, Math.round(period / 32));
  const local = new Float32Array(T);
  for (let t = 0; t < T; t++) {
    let s = 0;
    for (let k = -2 * w; k <= 2 * w; k++) s += (env[t + k] ?? 0) * Math.exp(-0.5 * (k / w) ** 2);
    local[t] = s;
  }
  const cost = new Float64Array(T);
  const back = new Int32Array(T).fill(-1);
  const lo = Math.round(period * 0.6);
  const hi = Math.round(period * 1.6);
  const TIGHT = 120;
  for (let t = 0; t < T; t++) {
    let best = 0;
    let from = -1;
    for (let d = lo; d <= hi && t - d >= 0; d++) {
      const c = cost[t - d]! - TIGHT * Math.log(d / period) ** 2;
      if (c > best) {
        best = c;
        from = t - d;
      }
    }
    cost[t] = local[t]! + best;
    back[t] = from;
  }
  let end = T - 1;
  for (let t = Math.max(0, T - Math.round(period)); t < T; t++) if (cost[t]! > cost[end]!) end = t;
  const beats: number[] = [];
  for (let t = end; t >= 0; t = back[t]!) beats.push(t / envRate);
  beats.reverse();
  return beats;
}

/** Cover the whole recording by continuing the first and last beat spacing. */
export function extendBeats(beats: number[], durationS: number, bpm: number): number[] {
  const step = 60 / bpm;
  const out = beats.length ? [...beats] : [0];
  const med = (xs: number[]) => {
    const d = xs.slice(1).map((x, i) => x - xs[i]!);
    d.sort((a, b) => a - b);
    return d[Math.floor(d.length / 2)] ?? step;
  };
  const head = med(out.slice(0, 9));
  const tail = med(out.slice(-9));
  while (out[0]! - head > -head * 0.5) out.unshift(out[0]! - head);
  while (out[out.length - 1]! < durationS) out.push(out[out.length - 1]! + tail);
  return out;
}

export function medianTempo(beats: number[]): number {
  const d = beats.slice(1).map((b, i) => b - beats[i]!);
  d.sort((a, b) => a - b);
  const m = d[Math.floor(d.length / 2)];
  return m ? 60 / m : 100;
}
