import type { RawNote } from './types';
import { TUNINGS, type TuningPreset } from '../domain/tuning';

export interface TuningGuess {
  preset: TuningPreset;
  /** Share of sounding time on this tuning's open strings, 0 to 1. */
  share: number;
  runnerUp: { preset: TuningPreset; share: number };
  clear: boolean;
}

/**
 * Guitarists lean on open strings, so the right tuning is the one whose open
 * pitches ring the most. Only half and whole steps down are compared, because
 * the altered tunings differ on too few strings to tell apart this way.
 */
export function guessTuning(notes: RawNote[]): TuningGuess {
  const time = new Map<number, number>();
  let total = 0;
  for (const n of notes) {
    const w = (n.endS - n.startS) * n.amp;
    time.set(n.pitch, (time.get(n.pitch) ?? 0) + w);
    total += w;
  }
  const ranked = TUNINGS.filter((t) => ['standard', 'eb', 'd'].includes(t.id))
    .map((preset) => ({
      preset,
      share: total ? preset.pitches.reduce((s, p) => s + (time.get(p) ?? 0), 0) / total : 0,
    }))
    .sort((a, b) => b.share - a.share);
  const top = ranked[0]!;
  const standard = ranked.find((r) => r.preset.id === 'standard')!;
  // Standard shares several open pitches with other tunings, so the others need a clear lead.
  const a = top.share > standard.share * 1.5 ? top : standard;
  const b = ranked.find((r) => r !== a)!;
  return { ...a, runnerUp: b, clear: a.share > 0.12 && a.share > b.share * 1.5 };
}
