/** Edits that involve the whole song or both guitars. */
import {
  MAX_FRET,
  beatStartTicks,
  durationTicks,
  emptyBar,
  normalizeTies,
  noteAt,
  notePitch,
  splitTicks,
  type Bar,
  type Beat,
  type Position,
  type TabNote,
} from '../domain/score';
import { partName, partScore, withPart, type Song, type SongPosition } from '../domain/song';
import { deleteBar, insertBar, isUnsure, setTimeSignature, type EditResult } from './commands';

export type SongEdit =
  { ok: true; song: Song; at?: SongPosition; notice?: string } | { ok: false; reason: string };

export function inPart(song: Song, part: number, r: EditResult): SongEdit {
  if (!r.ok) return r;
  return {
    ok: true,
    song: withPart(song, part, r.score),
    ...(r.at ? { at: { ...r.at, part } } : {}),
  };
}

/** Bars are shared, so adding, removing or resizing one changes every guitar. */
function inEveryPart(song: Song, part: number, f: (i: number) => EditResult): SongEdit {
  let out = song;
  let at: SongPosition | undefined;
  for (let i = 0; i < song.parts.length; i++) {
    const r = f(i);
    if (!r.ok) return r;
    out = withPart(out, i, r.score);
    if (i === part && r.at) at = { ...r.at, part };
  }
  return { ok: true, song: out, ...(at ? { at } : {}) };
}

export const insertBarAll = (song: Song, part: number, index: number) =>
  inEveryPart(song, part, (i) => insertBar(partScore(song, i), index));
export const deleteBarAll = (song: Song, part: number, index: number) =>
  inEveryPart(song, part, (i) => deleteBar(partScore(song, i), index));
export const setTimeSignatureAll = (song: Song, from: number, sig: [number, number]) =>
  inEveryPart(song, 0, (i) => setTimeSignature(partScore(song, i), from, sig));

export function addPart(song: Song): SongEdit {
  if (song.parts.length > 1) return { ok: false, reason: 'This tab already has two guitars.' };
  const first = song.parts[0]!;
  return {
    ok: true,
    song: {
      ...song,
      parts: [
        first,
        {
          name: partName(1),
          tuning: [...first.tuning],
          capo: first.capo,
          bars: first.bars.map((b) => emptyBar(b.timeSig)),
        },
      ],
    },
  };
}

export function removePart(song: Song, part: number): SongEdit {
  if (song.parts.length < 2) return { ok: false, reason: 'A tab needs at least one guitar.' };
  return { ok: true, song: { ...song, parts: song.parts.filter((_, i) => i !== part) } };
}

export function swapParts(song: Song): SongEdit {
  if (song.parts.length < 2) return { ok: false, reason: 'There is only one guitar.' };
  const [a, b] = song.parts as [Song['parts'][0], Song['parts'][0]];
  return {
    ok: true,
    song: {
      ...song,
      parts: [
        { ...b, name: a.name },
        { ...a, name: b.name },
      ],
    },
  };
}

interface Piece {
  bar: number;
  beat: number;
  tick: number;
  ticks: number;
}

/** Where a note starts and every beat it is held through. */
function piecesOf(bars: Bar[], p: Position): Piece[] {
  const out: Piece[] = [];
  let { bar, beat } = p;
  for (;;) {
    const b = bars[bar]!;
    out.push({ bar, beat, tick: beatStartTicks(b, beat), ticks: durationTicks(b.beats[beat]!) });
    beat++;
    if (beat >= b.beats.length) {
      bar++;
      beat = 0;
    }
    const next = bars[bar]?.beats[beat]?.notes.find((n) => n.string === p.string);
    if (!next?.tie) return out;
  }
}

/** Put a note into a bar at any moment, splitting beats where needed. Null if it cannot be written. */
function placeInBar(bar: Bar, tick: number, ticks: number, note: TabNote): Bar | null {
  const EPS = 0.01;
  let t = 0;
  const segs = bar.beats.map((b) => {
    const start = t;
    t += durationTicks(b);
    return { start, end: t, notes: b.notes, beat: b as Beat | null };
  });
  const cut = (at: number) => {
    const i = segs.findIndex((s) => s.start < at - EPS && s.end > at + EPS);
    if (i < 0) return;
    const s = segs[i]!;
    segs.splice(
      i,
      1,
      { start: s.start, end: at, notes: s.notes, beat: null },
      { start: at, end: s.end, notes: s.notes.map((n) => ({ ...n, tie: true })), beat: null },
    );
  };
  const end = tick + ticks;
  cut(tick);
  // Only end the note exactly where it stopped if silence follows. Otherwise let it ring.
  if (segs.some((s) => s.start < end && s.end > end && !s.notes.length)) cut(end);
  let first = true;
  for (const s of segs) {
    if (s.start < tick - EPS || s.start >= end - EPS) continue;
    const there = s.notes.find((n) => n.string === note.string);
    if (there && !there.tie) {
      if (first) return null;
      break;
    }
    s.notes = [
      ...s.notes.filter((n) => n.string !== note.string),
      first ? { ...note } : { ...note, tie: true },
    ].sort((a, b) => a.string - b.string);
    first = false;
  }
  if (first) return null;
  const beats: Beat[] = [];
  for (const s of segs) {
    if (s.beat) {
      beats.push({ ...s.beat, notes: s.notes });
      continue;
    }
    const lengths = splitTicks(Math.round(s.end - s.start));
    if (!lengths) return null;
    lengths.forEach((d, i) =>
      beats.push({ ...d, notes: s.notes.map((n) => (i ? { ...n, tie: true } : { ...n })) }),
    );
  }
  return { ...bar, beats };
}

/** Move notes to the other guitar at the same time and pitch. Held notes move whole. */
export function moveNotes(song: Song, from: number, picks: Position[]): SongEdit {
  if (song.parts.length < 2) return { ok: false, reason: 'Add a second guitar first.' };
  const to = 1 - from;
  const out = structuredClone(song);
  const src = partScore(out, from);
  const dst = partScore(out, to);
  let moved = 0;
  let stuck = 0;
  for (const p of picks) {
    const note = noteAt(src, p);
    if (!note || note.tie) continue;
    const pieces = piecesOf(src.bars, p);
    const pitch = notePitch(src, note);
    const wanted = dst.tuning
      .map((open, i) => ({ string: i + 1, fret: pitch - open - dst.capo }))
      .filter((c) => c.fret >= 0 && c.fret <= MAX_FRET)
      .sort(
        (a, b) =>
          Number(held(dst.bars, pieces[0]!, a.string)) -
            Number(held(dst.bars, pieces[0]!, b.string)) ||
          Math.abs(a.fret - note.fret) - Math.abs(b.fret - note.fret) ||
          Math.abs(a.string - note.string) - Math.abs(b.string - note.string),
      );
    let done = false;
    for (const c of wanted) {
      const next = pieces.map((q) => dst.bars[q.bar]!);
      const seen = new Map<number, Bar>();
      let ok = true;
      pieces.forEach((q, i) => {
        if (!ok) return;
        const copy: TabNote = { ...note, string: c.string, fret: c.fret };
        if (i) copy.tie = true;
        const bar = placeInBar(seen.get(q.bar) ?? next[i]!, q.tick, q.ticks, copy);
        if (bar) seen.set(q.bar, bar);
        // The start has to fit. A later held part may be cut short by another note.
        else if (i === 0) ok = false;
      });
      if (!ok) continue;
      for (const [k, bar] of seen) dst.bars[k] = bar;
      done = true;
      break;
    }
    if (!done) {
      stuck++;
      continue;
    }
    for (const q of pieces) {
      const beat = src.bars[q.bar]!.beats[q.beat]!;
      beat.notes = beat.notes.filter((n) => n.string !== p.string);
    }
    moved++;
  }
  if (!moved)
    return {
      ok: false,
      reason: stuck
        ? `${out.parts[to]!.name} has no free string for that note.`
        : 'There is no note here to move. Pick the beat where it starts.',
    };
  src.bars.forEach((b, i) => {
    if (b.beats.every((x) => !x.notes.length)) src.bars[i] = emptyBar(b.timeSig);
  });
  normalizeTies(src);
  normalizeTies(dst);
  return {
    ok: true,
    song: out,
    ...(stuck ? { notice: `Moved ${moved}. ${stuck} stayed because no string was free.` } : {}),
  };
}

/** True when an earlier note is still ringing on this string. */
function held(bars: Bar[], q: Piece, string: number): boolean {
  const bar = bars[q.bar]!;
  let t = 0;
  for (const b of bar.beats) {
    const end = t + durationTicks(b);
    if (q.tick >= t - 0.01 && q.tick < end - 0.01) return b.notes.some((n) => n.string === string);
    t = end;
  }
  return false;
}

export function beatPicks(song: Song, p: SongPosition): Position[] {
  const beat = song.parts[p.part]?.bars[p.bar]?.beats[p.beat];
  return (beat?.notes ?? []).map((n) => ({ bar: p.bar, beat: p.beat, string: n.string }));
}

export function barPicks(song: Song, part: number, from: number, to: number): Position[] {
  const out: Position[] = [];
  for (let bar = from; bar <= to; bar++)
    song.parts[part]!.bars[bar]?.beats.forEach((b, beat) =>
      b.notes.forEach((n) => out.push({ bar, beat, string: n.string })),
    );
  return out;
}

/** The beat in the other guitar that is sounding at the same moment. */
export function sameMoment(song: Song, p: SongPosition, part: number): SongPosition {
  const tick = beatStartTicks(song.parts[p.part]!.bars[p.bar]!, p.beat);
  const bar = song.parts[part]!.bars[p.bar]!;
  let beat = 0;
  while (beat + 1 < bar.beats.length && beatStartTicks(bar, beat + 1) <= tick + 0.01) beat++;
  return { ...p, part, beat };
}

/** Next unsure note among the given guitars, in playing order. */
export function nextUnsureIn(
  song: Song,
  from: SongPosition | null,
  below: number,
  parts: number[],
  dir: 1 | -1 = 1,
): SongPosition | null {
  const all: SongPosition[] = [];
  for (let bar = 0; bar < song.parts[0]!.bars.length; bar++)
    for (const part of parts)
      song.parts[part]!.bars[bar]!.beats.forEach((x, beat) => {
        const n = x.notes.find((y) => isUnsure(y, below));
        if (n) all.push({ part, bar, beat, string: n.string });
      });
  if (!all.length) return null;
  const key = (p: SongPosition) => p.bar * 10000 + p.part * 1000 + p.beat;
  const list = dir === 1 ? all : [...all].reverse();
  if (!from) return list[0]!;
  return list.find((p) => (dir === 1 ? key(p) > key(from) : key(p) < key(from))) ?? list[0]!;
}
