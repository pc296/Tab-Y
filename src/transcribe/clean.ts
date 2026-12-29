import type { RawNote } from './types';

/** Overtone suspicion rises from F#4 to B4, frets 2 to 7 of the high string in standard tuning. */
const TRUSTED_PITCH = 66;
const SUSPECT_PITCH = 71;

/**
 * Remove notes a guitar in this tuning could not have played, and likely false ones:
 * faint overtones of a lower note that started at the same moment.
 */
export function cleanNotes(
  notes: RawNote[],
  tuning: number[],
  capo: number,
  sensitivity: number,
): RawNote[] {
  const low = Math.min(...tuning) + capo;
  const high = Math.max(...tuning) + 20;
  const minAmp = 0.52 - 0.32 * sensitivity;
  const list = notes
    .filter((n) => n.pitch >= low && n.pitch <= high && n.amp >= minAmp)
    .sort((a, b) => a.startS - b.startS || a.pitch - b.pitch);
  const OVERTONES = new Set([12, 19, 24, 28, 31]);
  return list.filter((n, i) => {
    for (let j = i - 1; j >= 0 && n.startS - list[j]!.startS < 0.06; j--)
      if (overtone(n, list[j]!)) return false;
    for (let j = i + 1; j < list.length && list[j]!.startS - n.startS < 0.06; j++)
      if (overtone(n, list[j]!)) return false;
    return true;
  });
  function overtone(n: RawNote, base: RawNote): boolean {
    if (!OVERTONES.has(n.pitch - base.pitch)) return false;
    // Low octaves and fifths are usually real chord notes. High ones rarely are.
    const high = Math.min(
      1,
      Math.max(0, (n.pitch - TRUSTED_PITCH) / (SUSPECT_PITCH - TRUSTED_PITCH)),
    );
    const limit = 0.6 - 0.2 * sensitivity + high * (0.45 - 0.1 * sensitivity);
    return n.amp < base.amp * limit;
  }
}
