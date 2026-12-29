/**
 * A saved song: one or two guitar parts that share the same bars.
 * Editing works on one part at a time through `partScore`, so most edit
 * commands never need to know how many guitars there are.
 */
import {
  createScore,
  forEachBeat,
  validateScore,
  type Bar,
  type Position,
  type TabScore,
} from './score';

export const SONG_VERSION = 2;
export const MAX_PARTS = 2;

export interface Part {
  name: string;
  /** MIDI pitch per string, string 1 first. */
  tuning: number[];
  capo: number;
  bars: Bar[];
}

export interface Song {
  schemaVersion: number;
  title: string;
  artist: string;
  tempoBpm: number;
  parts: Part[];
}

export interface SongPosition extends Position {
  part: number;
}

export const partName = (i: number) => `Guitar ${i + 1}`;

export function partScore(song: Song, i: number): TabScore {
  const p = song.parts[i]!;
  return {
    schemaVersion: 1,
    title: song.title,
    artist: song.artist,
    tempoBpm: song.tempoBpm,
    tuning: p.tuning,
    capo: p.capo,
    bars: p.bars,
  };
}

export function withPart(song: Song, i: number, s: TabScore): Song {
  return {
    ...song,
    parts: song.parts.map((p, k) =>
      k === i ? { ...p, tuning: s.tuning, capo: s.capo, bars: s.bars } : p,
    ),
  };
}

export function songFromScores(scores: TabScore[], names?: string[]): Song {
  const first = scores[0]!;
  return {
    schemaVersion: SONG_VERSION,
    title: first.title,
    artist: first.artist,
    tempoBpm: first.tempoBpm,
    parts: scores.map((s, i) => ({
      name: names?.[i] ?? partName(i),
      tuning: s.tuning,
      capo: s.capo,
      bars: s.bars,
    })),
  };
}

export function createSong(init: Parameters<typeof createScore>[0] = {}): Song {
  return songFromScores([createScore(init)]);
}

export const barCount = (song: Song) => song.parts[0]!.bars.length;

export function hasHumanNotes(song: Song): boolean {
  let found = false;
  song.parts.forEach((_, i) =>
    forEachBeat(partScore(song, i), (b) => {
      if (b.notes.some((n) => n.origin === 'human')) found = true;
    }),
  );
  return found;
}

/** Accepts any version ever saved. Version 1 held a single guitar. */
export function upgradeSong(data: unknown): Song {
  const s = data as Partial<Song & TabScore> | null;
  if (s && typeof s === 'object' && s.schemaVersion === 1 && Array.isArray(s.bars))
    return songFromScores([s as TabScore]);
  return data as Song;
}

/** Problems that would make a song unsafe to save or render. Empty means valid. */
export function validateSong(data: unknown): string[] {
  const s = data as Song;
  if (!s || typeof s !== 'object') return ['Not a tab.'];
  if (s.schemaVersion !== SONG_VERSION) return [`Unsupported version ${String(s.schemaVersion)}.`];
  if (!Array.isArray(s.parts) || s.parts.length < 1 || s.parts.length > MAX_PARTS)
    return ['The guitar parts are damaged.'];
  if (!s.parts.every((p) => p && typeof p.name === 'string')) return ['A guitar has no name.'];
  const e = s.parts.flatMap((_, i) =>
    validateScore(partScore(s, i)).map((m) => (s.parts.length > 1 ? `${partName(i)}: ${m}` : m)),
  );
  if (e.length) return e;
  const shape = (p: Part) => p.bars.map((b) => b.timeSig.join('/')).join(' ');
  if (s.parts.some((p) => shape(p) !== shape(s.parts[0]!)))
    e.push('The two guitars have different bars.');
  return e;
}
