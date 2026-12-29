/** Edits. Each takes a score and returns a new one, or a reason it could not be done. */
import {
  barTicks,
  beatStartTicks,
  durationTicks,
  emptyBar,
  normalizeTies,
  noteAt,
  notePitch,
  restBeats,
  MAX_FRET,
  type Bar,
  type Beat,
  type Duration,
  type Position,
  type TabNote,
  type TabScore,
  type Technique,
} from '../domain/score';
import { assignFingering } from '../fingering/assign';

export type EditResult =
  { ok: true; score: TabScore; at?: Position } | { ok: false; reason: string };

const fail = (reason: string): EditResult => ({ ok: false, reason });
const clone = (s: TabScore): TabScore => structuredClone(s);
const done = (score: TabScore, at?: Position): EditResult => ({
  ok: true,
  score: normalizeTies(score),
  ...(at ? { at } : {}),
});

function beatOf(s: TabScore, p: Position): Beat | undefined {
  return s.bars[p.bar]?.beats[p.beat];
}

export function setFret(score: TabScore, p: Position, fret: number): EditResult {
  if (fret < 0 || fret > MAX_FRET) return fail(`Frets go from 0 to ${MAX_FRET}.`);
  const s = clone(score);
  const beat = beatOf(s, p);
  if (!beat) return fail('Pick a beat first.');
  const old = beat.notes.find((n) => n.string === p.string);
  beat.notes = beat.notes.filter((n) => n.string !== p.string);
  const note: TabNote = { string: p.string, fret, origin: 'human' };
  if (old?.tech) note.tech = old.tech;
  beat.notes.push(note);
  beat.notes.sort((a, b) => a.string - b.string);
  return done(s);
}

export function deleteNote(score: TabScore, p: Position): EditResult {
  if (!noteAt(score, p)) return fail('There is no note on this string.');
  const s = clone(score);
  const beat = beatOf(s, p)!;
  beat.notes = beat.notes.filter((n) => n.string !== p.string);
  return done(s);
}

export function clearBeat(score: TabScore, p: Position): EditResult {
  const s = clone(score);
  const beat = beatOf(s, p);
  if (!beat) return fail('Pick a beat first.');
  beat.notes = [];
  return done(s);
}

/** Mark notes as checked by a person. */
export function confirmBeat(score: TabScore, p: Position): EditResult {
  const s = clone(score);
  const beat = beatOf(s, p);
  if (!beat) return fail('Pick a beat first.');
  for (const n of beat.notes) {
    n.origin = 'human';
    delete n.confidence;
  }
  return done(s);
}

/** The bar stays full: a longer beat uses up what follows, a shorter one leaves a rest. */
export function setDuration(score: TabScore, p: Position, d: Duration): EditResult {
  const s = clone(score);
  const bar = s.bars[p.bar];
  const beat = bar?.beats[p.beat];
  if (!bar || !beat) return fail('Pick a beat first.');
  const start = beatStartTicks(bar, p.beat);
  const want = durationTicks(d);
  if (start + want > barTicks(bar.timeSig))
    return fail('That is too long for the rest of this bar.');
  const next: Beat = { value: d.value, dots: d.dots, notes: beat.notes };
  if (d.tuplet) next.tuplet = d.tuplet;
  const after = bar.beats.slice(p.beat + 1);
  let gap = durationTicks(beat) - want;
  while (gap < 0 && after.length) gap += durationTicks(after.shift()!);
  const rests = restBeats(gap);
  if (!rests) return fail('That length does not fit here. Change the notes around it first.');
  bar.beats = [...bar.beats.slice(0, p.beat), next, ...rests, ...after];
  return done(s);
}

/** Split a beat in two so a note can be added in the second half. */
export function splitBeat(score: TabScore, p: Position): EditResult {
  const beat = beatOf(score, p);
  if (!beat) return fail('Pick a beat first.');
  if (beat.value === 32) return fail('This is already the shortest length.');
  if (beat.dots) return setDuration(score, p, { ...stripNotes(beat), dots: 0 });
  return setDuration(score, p, {
    ...stripNotes(beat),
    value: (beat.value * 2) as Duration['value'],
  });
}

function stripNotes(b: Beat): Duration {
  return { value: b.value, dots: b.dots, ...(b.tuplet ? { tuplet: b.tuplet } : {}) };
}

function chainFrom(s: TabScore, p: Position): TabNote[] {
  const first = noteAt(s, p);
  if (!first) return [];
  const out = [first];
  let { bar, beat } = p;
  for (;;) {
    beat++;
    if (beat >= (s.bars[bar]?.beats.length ?? 0)) {
      bar++;
      beat = 0;
    }
    const n = s.bars[bar]?.beats[beat]?.notes.find((x) => x.string === p.string);
    if (!n?.tie) return out;
    out.push(n);
  }
}

/** Same pitch, next string over. `dir` +1 goes toward the low strings. */
export function moveToString(score: TabScore, p: Position, dir: 1 | -1): EditResult {
  const s = clone(score);
  const note = noteAt(s, p);
  if (!note) return fail('There is no note on this string.');
  if (note.tie) return fail('Move the note where it starts, not where it is held.');
  const target = p.string + dir;
  if (target < 1 || target > s.tuning.length) return fail('There is no string there.');
  if (noteAt(s, { ...p, string: target })) return fail('That string already has a note.');
  const fret = notePitch(s, note) - s.tuning[target - 1]! - s.capo;
  if (fret < 0 || fret > MAX_FRET) return fail('That string cannot play this pitch.');
  for (const n of chainFrom(s, p)) {
    n.string = target;
    n.fret = fret;
  }
  note.origin = 'human';
  delete note.confidence;
  return done(s, { ...p, string: target });
}

/** Move one note to the beat before or after it. */
export function moveInTime(score: TabScore, p: Position, dir: 1 | -1): EditResult {
  const s = clone(score);
  const note = noteAt(s, p);
  if (!note) return fail('There is no note on this string.');
  const to = stepBeat(s, p, dir);
  if (!to) return fail('There is no beat there.');
  if (noteAt(s, to)) return fail('That beat already has a note on this string.');
  const from = beatOf(s, p)!;
  from.notes = from.notes.filter((n) => n !== note);
  delete note.tie;
  note.origin = 'human';
  const dest = beatOf(s, to)!;
  dest.notes.push(note);
  dest.notes.sort((a, b) => a.string - b.string);
  return done(s, to);
}

export function stepBeat(s: TabScore, p: Position, dir: 1 | -1): Position | null {
  let { bar, beat } = p;
  beat += dir;
  if (beat < 0) {
    bar--;
    if (bar < 0) return null;
    beat = s.bars[bar]!.beats.length - 1;
  } else if (beat >= (s.bars[bar]?.beats.length ?? 0)) {
    bar++;
    if (bar >= s.bars.length) return null;
    beat = 0;
  }
  return { ...p, bar, beat };
}

export function toggleTie(score: TabScore, p: Position): EditResult {
  const s = clone(score);
  const prev = stepBeat(s, p, -1);
  const from = prev && noteAt(s, prev);
  const here = noteAt(s, p);
  if (here?.tie) {
    delete here.tie;
    return done(s);
  }
  if (!from) return fail('A held note needs a note on the same string just before it.');
  const beat = beatOf(s, p)!;
  beat.notes = beat.notes.filter((n) => n.string !== p.string);
  beat.notes.push({ string: p.string, fret: from.fret, tie: true, origin: 'human' });
  beat.notes.sort((a, b) => a.string - b.string);
  return done(s);
}

export function toggleTechnique(score: TabScore, p: Position, t: Technique): EditResult {
  const s = clone(score);
  const n = noteAt(s, p);
  if (!n) return fail('There is no note on this string.');
  const has = n.tech?.includes(t);
  n.tech = has ? n.tech!.filter((x) => x !== t) : [...(n.tech ?? []), t];
  if (!n.tech.length) delete n.tech;
  return done(s);
}

export function insertBar(score: TabScore, index: number, bar?: Bar): EditResult {
  const s = clone(score);
  const near = s.bars[Math.min(index, s.bars.length - 1)]!;
  s.bars.splice(index, 0, bar ? structuredClone(bar) : emptyBar(near.timeSig));
  return done(s, { bar: index, beat: 0, string: 1 });
}

export function deleteBar(score: TabScore, index: number): EditResult {
  if (score.bars.length <= 1) return fail('A tab needs at least one bar.');
  const s = clone(score);
  s.bars.splice(index, 1);
  return done(s, { bar: Math.min(index, s.bars.length - 1), beat: 0, string: 1 });
}

export function replaceBar(score: TabScore, index: number, bar: Bar): EditResult {
  const s = clone(score);
  if (!s.bars[index]) return fail('Pick a bar first.');
  if (bar.beats.some((b) => b.notes.some((n) => n.string > s.tuning.length)))
    return fail('The copied bar uses more strings than this tab has.');
  s.bars[index] = structuredClone(bar);
  return done(s, { bar: index, beat: 0, string: 1 });
}

/** New bar length from one bar on. Notes past the new end are cut, short bars get rests. */
export function setTimeSignature(
  score: TabScore,
  fromBar: number,
  sig: [number, number],
): EditResult {
  const s = clone(score);
  const old = s.bars[fromBar]?.timeSig.join('/');
  for (let i = fromBar; i < s.bars.length; i++) {
    const bar = s.bars[i]!;
    if (bar.timeSig.join('/') !== old) break;
    const cap = barTicks(sig);
    const beats: Beat[] = [];
    let t = 0;
    for (const b of bar.beats) {
      const len = durationTicks(b);
      if (t + len > cap) break;
      beats.push(b);
      t += len;
    }
    const rests = restBeats(cap - t);
    if (!rests) return fail(`Bar ${i + 1} cannot be changed to that length.`);
    bar.beats = [...beats, ...rests];
    bar.timeSig = [...sig];
  }
  return done(s);
}

/**
 * Change tuning or capo.
 * keepPitch: the music sounds the same, so frets are worked out again.
 * keepFrets: the numbers stay, so the music sounds higher or lower.
 */
export function retune(
  score: TabScore,
  tuning: number[],
  capo: number,
  mode: 'keepPitch' | 'keepFrets',
): EditResult & { dropped?: number } {
  const s = clone(score);
  if (mode === 'keepFrets') {
    if (tuning.length < s.tuning.length) return fail('The new tuning has fewer strings.');
    s.tuning = [...tuning];
    s.capo = capo;
    return done(s);
  }
  const groups: { heads: TabNote[]; chains: TabNote[][] }[] = [];
  s.bars.forEach((bar, bi) =>
    bar.beats.forEach((beat, i) => {
      const heads = beat.notes.filter((n) => !n.tie);
      if (heads.length)
        groups.push({
          heads,
          chains: heads.map((n) => chainFrom(s, { bar: bi, beat: i, string: n.string })),
        });
    }),
  );
  const placed = assignFingering(
    groups.map((g) =>
      g.heads.map((n) => ({
        pitch: notePitch(s, n),
        weight: n.origin === 'human' ? 2 : (n.confidence ?? 1),
      })),
    ),
    tuning,
    capo,
  );
  const gone = new Set<TabNote>();
  let dropped = 0;
  groups.forEach((g, gi) =>
    g.chains.forEach((chain, k) => {
      const to = placed[gi]![k];
      if (!to) dropped++;
      for (const n of chain) {
        if (to) {
          n.string = to.string;
          n.fret = to.fret;
        } else gone.add(n);
      }
    }),
  );
  for (const bar of s.bars)
    for (const beat of bar.beats) {
      const seen = new Set<number>();
      beat.notes = beat.notes
        // A held note gives way when a new note needs its string.
        .sort((a, b) => Number(!!a.tie) - Number(!!b.tie))
        .filter((n) => !gone.has(n) && !seen.has(n.string) && seen.add(n.string))
        .sort((a, b) => a.string - b.string);
    }
  s.tuning = [...tuning];
  s.capo = capo;
  return { ...done(s), dropped };
}

/** Next beat holding a note the model was unsure about. */
export function nextUnsure(
  score: TabScore,
  from: Position | null,
  below: number,
  dir: 1 | -1 = 1,
): Position | null {
  const all: Position[] = [];
  score.bars.forEach((b, bar) =>
    b.beats.forEach((x, beat) => {
      const n = x.notes.find((y) => isUnsure(y, below));
      if (n) all.push({ bar, beat, string: n.string });
    }),
  );
  if (!all.length) return null;
  const key = (p: Position) => p.bar * 1000 + p.beat;
  const list = dir === 1 ? all : [...all].reverse();
  if (!from) return list[0]!;
  return list.find((p) => (dir === 1 ? key(p) > key(from) : key(p) < key(from))) ?? list[0]!;
}

export function isUnsure(n: TabNote, below: number): boolean {
  return n.origin === 'model' && !n.tie && (n.confidence ?? 1) < below;
}
