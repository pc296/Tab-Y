/** The Tab-y score. This is the saved format; everything on screen is generated from it. */

export const SCHEMA_VERSION = 1;
export const QUARTER_TICKS = 960;
export const MAX_FRET = 24;

export type DurationValue = 1 | 2 | 4 | 8 | 16 | 32;
export type Technique = 'hammer' | 'slide' | 'bend' | 'vibrato' | 'palmMute' | 'letRing' | 'dead';

export interface Duration {
  value: DurationValue;
  dots: 0 | 1;
  /** 3 means three notes in the time of two. */
  tuplet?: 3;
}

export interface TabNote {
  /** 1 is the highest-sounding string. */
  string: number;
  /** Counted from the capo. */
  fret: number;
  /** Held over from the previous beat, not struck again. */
  tie?: boolean;
  tech?: Technique[];
  /** 0 to 1. Only set by transcription. */
  confidence?: number;
  origin: 'model' | 'human';
}

export interface Beat extends Duration {
  /** Empty means a rest. */
  notes: TabNote[];
}

export interface Bar {
  timeSig: [number, number];
  beats: Beat[];
}

export interface TabScore {
  schemaVersion: number;
  title: string;
  artist: string;
  /** MIDI pitch per string, string 1 first. */
  tuning: number[];
  capo: number;
  tempoBpm: number;
  bars: Bar[];
}

export interface Position {
  bar: number;
  beat: number;
  string: number;
}

export function durationTicks(d: Duration): number {
  let t = (QUARTER_TICKS * 4) / d.value;
  if (d.dots === 1) t *= 1.5;
  if (d.tuplet === 3) t = (t * 2) / 3;
  return t;
}

export function barTicks([num, den]: [number, number]): number {
  return (num * QUARTER_TICKS * 4) / den;
}

export function beatStartTicks(bar: Bar, beatIndex: number): number {
  let t = 0;
  for (let i = 0; i < beatIndex; i++) t += durationTicks(bar.beats[i]!);
  return t;
}

const VALUES: DurationValue[] = [1, 2, 4, 8, 16, 32];
const STRAIGHT: Duration[] = VALUES.flatMap((value): Duration[] =>
  value === 32
    ? [{ value, dots: 0 }]
    : [
        { value, dots: 1 },
        { value, dots: 0 },
      ],
).sort((a, b) => durationTicks(b) - durationTicks(a));
const TRIPLET: Duration[] = VALUES.map((value) => ({ value, dots: 0, tuplet: 3 }));

/** Split a length into written durations, longest first. Null when it cannot be written. */
export function splitTicks(ticks: number): Duration[] | null {
  const out: Duration[] = [];
  let left = ticks;
  const thirty2nd = durationTicks({ value: 32, dots: 0 });
  // Peel triplets off until what is left sits on the straight grid.
  while (left > 0 && left % thirty2nd !== 0) {
    const t = TRIPLET.find((d) => durationTicks(d) <= left);
    if (!t) return null;
    out.push({ ...t });
    left -= durationTicks(t);
  }
  while (left > 0) {
    const s = STRAIGHT.find((d) => durationTicks(d) <= left);
    if (!s) return null;
    out.push({ ...s });
    left -= durationTicks(s);
  }
  return out;
}

export function restBeats(ticks: number): Beat[] | null {
  return splitTicks(ticks)?.map((d) => ({ ...d, notes: [] })) ?? null;
}

export function emptyBar(timeSig: [number, number]): Bar {
  return { timeSig: [...timeSig], beats: restBeats(barTicks(timeSig)) ?? [] };
}

export function createScore(init: Partial<TabScore> & { barCount?: number } = {}): TabScore {
  const { barCount = 4, ...rest } = init;
  return {
    schemaVersion: SCHEMA_VERSION,
    title: 'Untitled',
    artist: '',
    tuning: [64, 59, 55, 50, 45, 40],
    capo: 0,
    tempoBpm: 100,
    bars: Array.from({ length: barCount }, () => emptyBar([4, 4])),
    ...rest,
  };
}

export function notePitch(score: Pick<TabScore, 'tuning' | 'capo'>, n: TabNote): number {
  return (score.tuning[n.string - 1] ?? 0) + score.capo + n.fret;
}

export function noteAt(score: TabScore, p: Position): TabNote | undefined {
  return score.bars[p.bar]?.beats[p.beat]?.notes.find((n) => n.string === p.string);
}

/** Visit every beat in order. */
export function forEachBeat(
  score: TabScore,
  fn: (beat: Beat, bar: number, index: number) => void,
): void {
  score.bars.forEach((b, bi) => b.beats.forEach((x, i) => fn(x, bi, i)));
}

/** A tie needs the same string sounding just before it. Fix or drop ties that lost their start. */
export function normalizeTies(score: TabScore): TabScore {
  let prev: Beat | null = null;
  forEachBeat(score, (beat) => {
    for (const n of beat.notes) {
      if (!n.tie) continue;
      const from: TabNote | undefined = prev?.notes.find((p) => p.string === n.string);
      if (from) n.fret = from.fret;
      else delete n.tie;
    }
    prev = beat;
  });
  return score;
}

/** Problems that would make a score unsafe to save or render. Empty means valid. */
export function validateScore(s: unknown): string[] {
  const e: string[] = [];
  const score = s as TabScore;
  if (!score || typeof score !== 'object') return ['Not a tab.'];
  if (score.schemaVersion !== SCHEMA_VERSION)
    e.push(`Unsupported version ${String(score.schemaVersion)}.`);
  if (typeof score.title !== 'string' || typeof score.artist !== 'string')
    e.push('Title or artist is missing.');
  const strings = Array.isArray(score.tuning) ? score.tuning.length : 0;
  if (
    strings < 4 ||
    strings > 9 ||
    !score.tuning.every((p) => Number.isInteger(p) && p > 0 && p < 128)
  )
    e.push('Tuning is not valid.');
  if (!Number.isInteger(score.capo) || score.capo < 0 || score.capo > 12)
    e.push('Capo is not valid.');
  if (!(score.tempoBpm >= 20 && score.tempoBpm <= 400)) e.push('Tempo is not valid.');
  if (!Array.isArray(score.bars) || score.bars.length === 0) return [...e, 'There are no bars.'];
  score.bars.forEach((b, i) => {
    if (!Array.isArray(b?.beats) || !Array.isArray(b.timeSig)) {
      e.push(`Bar ${i + 1} is damaged.`);
      return;
    }
    const [n, d] = b.timeSig;
    if (!(Number.isInteger(n) && n > 0 && n <= 32 && [1, 2, 4, 8, 16, 32].includes(d))) {
      e.push(`Bar ${i + 1} has a time signature that is not valid.`);
      return;
    }
    if (!b.beats.every((x) => VALUES.includes(x?.value) && Array.isArray(x.notes))) {
      e.push(`Bar ${i + 1} is damaged.`);
      return;
    }
    const sum = b.beats.reduce((a, x) => a + durationTicks(x), 0);
    if (Math.abs(sum - barTicks(b.timeSig)) > 0.5) e.push(`Bar ${i + 1} is the wrong length.`);
    for (const beat of b.beats) {
      const used = new Set<number>();
      for (const x of beat.notes) {
        if (
          !(Number.isInteger(x.string) && x.string >= 1 && x.string <= strings) ||
          used.has(x.string)
        )
          e.push(`Bar ${i + 1} has a note on a string that is not valid.`);
        if (!(Number.isInteger(x.fret) && x.fret >= 0 && x.fret <= 36))
          e.push(`Bar ${i + 1} has a fret that is not valid.`);
        used.add(x.string);
      }
    }
  });
  return e;
}
