/** Reads Guitar Pro, MusicXML and other files alphaTab understands into our score. */
import * as alphaTab from '@coderline/alphatab';
import {
  SCHEMA_VERSION,
  barTicks,
  durationTicks,
  normalizeTies,
  splitTicks,
  type Bar,
  type Beat,
  type Duration,
  type TabNote,
  type TabScore,
  type Technique,
} from '../domain/score';

import { songFromScores, type Song } from '../domain/song';

export interface TrackChoice {
  index: number;
  name: string;
  strings: number;
  notes: number;
}

export interface ImportedFile {
  title: string;
  artist: string;
  tracks: TrackChoice[];
  /** One or two tracks. The first becomes Guitar 1. */
  read(tracks: number[]): { song: Song; notices: string[] };
}

type AtBeat = alphaTab.model.Beat;

export function openTabFile(data: Uint8Array): ImportedFile {
  const src = alphaTab.importer.ScoreLoader.loadScoreFromBytes(data, new alphaTab.Settings());
  const tracks = src.tracks
    .map((t, index) => {
      const staff = t.staves[0]!;
      return {
        index,
        name: t.name || `Track ${index + 1}`,
        strings: staff.isPercussion ? 0 : staff.tuning.length,
        notes: staff.bars.reduce(
          (n, b) => n + (b.voices[0]?.beats.reduce((m, x) => m + x.notes.length, 0) ?? 0),
          0,
        ),
      };
    })
    .filter((t) => t.strings >= 4 && t.strings <= 9);
  return {
    title: src.title || 'Untitled',
    artist: src.artist || '',
    tracks,
    read: (picked) => {
      const parts = picked.map((t) => readTrack(src, t));
      const names = picked.map((t) => tracks.find((x) => x.index === t)!.name);
      return {
        song: songFromScores(
          parts.map((p) => p.score),
          names,
        ),
        notices: [...new Set(parts.flatMap((p) => p.notices))],
      };
    },
  };
}

/** Bars in the order they are played. */
export function playOrder(bars: alphaTab.model.MasterBar[]): number[] {
  const order: number[] = [];
  let start = 0;
  let pass = 1;
  let i = 0;
  while (i < bars.length && order.length < 2000) {
    const b = bars[i]!;
    if (b.isRepeatStart && i !== start) {
      start = i;
      pass = 1;
    }
    if (b.alternateEndings && !(b.alternateEndings & (1 << (pass - 1)))) {
      i++;
      continue;
    }
    order.push(i);
    if (b.isRepeatEnd) {
      if (pass < b.repeatCount) {
        pass++;
        i = start;
        continue;
      }
      start = i + 1;
      pass = 1;
    }
    i++;
  }
  return order;
}

function readTrack(src: alphaTab.model.Score, track: number) {
  const staff = src.tracks[track]!.staves[0]!;
  const notices = new Set<string>();
  const strings = staff.tuning.length;
  const order = playOrder(src.masterBars);
  if (order.length !== src.masterBars.length) notices.add('Repeats were written out in full.');
  if (src.masterBars.some((b, i) => i > 0 && b.tempoAutomations.length))
    notices.add('Tempo changes were left out. The first tempo is used.');

  const bars: Bar[] = order.map((bi) => {
    const mb = src.masterBars[bi]!;
    const timeSig: [number, number] = [mb.timeSignatureNumerator, mb.timeSignatureDenominator];
    const bar = staff.bars[bi]!;
    if (bar.voices.slice(1).some((v) => v.beats.some((x) => x.notes.length)))
      notices.add('Only the first voice of each bar was imported.');
    const list = (bar.voices[0]?.beats ?? []).filter((b) => {
      if (b.graceType !== 0) notices.add('Grace notes were left out.');
      return b.graceType === 0;
    });
    const exact = list.map((b): Beat | null => {
      const d = exactDuration(b);
      return d && { ...d, notes: notesOf(b, strings) };
    });
    const total = exact.reduce((t, b) => (b ? t + durationTicks(b) : NaN), 0);
    if (total === barTicks(timeSig)) return { timeSig, beats: exact as Beat[] };
    if (list.some((b) => b.notes.length))
      notices.add('Some rhythms were rounded to the nearest 32nd note.');
    return { timeSig, beats: rounded(list, barTicks(timeSig), strings) };
  });

  const score: TabScore = normalizeTies({
    schemaVersion: SCHEMA_VERSION,
    title: src.title || 'Untitled',
    artist: src.artist || '',
    tuning: [...staff.tuning],
    capo: staff.capo,
    tempoBpm: Math.min(400, Math.max(20, Math.round(src.tempo))),
    bars,
  });
  return { score, notices: [...notices] };
}

function exactDuration(b: AtBeat): Duration | null {
  const value = b.duration as number;
  if (![1, 2, 4, 8, 16, 32].includes(value) || b.dots > 1) return null;
  const d: Duration = { value: value as Duration['value'], dots: b.dots as 0 | 1 };
  if (b.hasTuplet) {
    if (b.tupletNumerator !== 3 || b.tupletDenominator !== 2 || b.dots) return null;
    d.tuplet = 3;
  }
  return d;
}

function notesOf(b: AtBeat, strings: number): TabNote[] {
  return b.notes
    .filter((n) => n.string >= 1 && n.fret >= 0)
    .map((n) => {
      const out: TabNote = {
        string: strings - n.string + 1,
        fret: Math.min(36, n.fret),
        origin: 'human',
      };
      if (n.isTieDestination) out.tie = true;
      const tech: Technique[] = [];
      if (n.isHammerPullOrigin) tech.push('hammer');
      if (n.slideOutType !== 0) tech.push('slide');
      if (n.hasBend) tech.push('bend');
      if (n.vibrato !== 0) tech.push('vibrato');
      if (n.isPalmMute) tech.push('palmMute');
      if (n.isLetRing) tech.push('letRing');
      if (n.isDead) tech.push('dead');
      if (tech.length) out.tech = tech;
      return out;
    })
    .sort((x, y) => x.string - y.string);
}

function rounded(list: AtBeat[], length: number, strings: number): Beat[] {
  const GRID = 120;
  const at = new Map<number, TabNote[]>([[0, []]]);
  for (const b of list) {
    const t = Math.min(length - GRID, Math.round(b.displayStart / GRID) * GRID);
    if (t >= 0 && !at.get(t)?.length) at.set(t, notesOf(b, strings));
  }
  const starts = [...at.keys()].sort((a, b) => a - b);
  return starts.flatMap((s, i) =>
    splitTicks((starts[i + 1] ?? length) - s)!.map((d, k): Beat => ({
      ...d,
      notes: at
        .get(s)!
        .map((n) => (k ? { string: n.string, fret: n.fret, tie: true, origin: n.origin } : n)),
    })),
  );
}
