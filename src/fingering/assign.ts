/**
 * Choose a string and fret for every pitch.
 * Each chord gets its playable shapes; a shortest-path search then picks the
 * sequence with the least stretching and hand movement.
 */
export interface PitchIn {
  pitch: number;
  /** Lower-weight notes are dropped first when a chord cannot be played. */
  weight: number;
}
export interface Placed {
  string: number;
  fret: number;
}
export interface AssignOptions {
  maxFret?: number;
  maxSpan?: number;
}

interface Shape {
  placed: (Placed | null)[];
  cost: number;
  /** Fret under the index finger, or null when everything is open. */
  pos: number | null;
}

const MAX_SHAPES = 60;

function shapesFor(notes: PitchIn[], open: number[], maxFret: number, maxSpan: number): Shape[] {
  const out: Shape[] = [];
  const order = notes.map((_, i) => i).sort((a, b) => notes[a]!.pitch - notes[b]!.pitch);
  const placed: (Placed | null)[] = notes.map(() => null);
  const used = new Set<number>();
  const walk = (k: number, lo: number, hi: number): void => {
    if (k === order.length) {
      if (hi < 0) out.push(score(placed, lo, hi, null));
      // The same notes can be played with the hand a little lower.
      else for (let p = Math.max(1, hi - 3); p <= lo; p++) out.push(score(placed, lo, hi, p));
      if (hi - lo > 3) out.push(score(placed, lo, hi, lo));
      return;
    }
    const i = order[k]!;
    for (let s = open.length - 1; s >= 0; s--) {
      if (used.has(s)) continue;
      const fret = notes[i]!.pitch - open[s]!;
      if (fret < 0 || fret > maxFret) continue;
      const nlo = fret === 0 ? lo : Math.min(lo, fret);
      const nhi = fret === 0 ? hi : Math.max(hi, fret);
      if (nhi - nlo > maxSpan) continue;
      used.add(s);
      placed[i] = { string: s + 1, fret };
      walk(k + 1, nlo, nhi);
      used.delete(s);
      placed[i] = null;
    }
  };
  walk(0, Infinity, -Infinity);
  return out
    .filter((s) => Number.isFinite(s.cost))
    .sort((a, b) => a.cost - b.cost)
    .slice(0, MAX_SHAPES);
}

function score(placed: (Placed | null)[], lo: number, hi: number, pos: number | null): Shape {
  const list = placed.filter((p): p is Placed => p !== null);
  const fretted = list.filter((p) => p.fret > 0);
  let cost = 0;
  if (pos !== null) {
    const span = hi - lo;
    cost += span <= 2 ? span * 0.4 : 0.8 + (span - 2) * 1.6;
    cost += pos * 0.1 + lo * 0.1;
    // One finger can cover the lowest fret across strings.
    const fingers = (lo === pos ? 1 : 0) + fretted.filter((p) => p.fret > pos).length;
    if (fingers > 4) return { placed: [...placed], cost: Infinity, pos };
    cost += fingers * 0.15;
    // Open strings ring well near the nut and are awkward far from it.
    const opens = list.length - fretted.length;
    if (pos > 5) cost += opens * (pos - 5) * 0.35;
  }
  const strings = list.map((p) => p.string);
  const gaps = Math.max(...strings) - Math.min(...strings) + 1 - strings.length;
  cost += gaps * 0.2;
  return { placed: [...placed], cost, pos };
}

export function assignFingering(
  chords: PitchIn[][],
  tuning: number[],
  capo = 0,
  opts: AssignOptions = {},
): (Placed | null)[][] {
  const maxFret = opts.maxFret ?? 20 - capo;
  const maxSpan = opts.maxSpan ?? 4;
  const open = tuning.map((t) => t + capo);

  const layers = chords.map((notes) => {
    const keep = notes.map((_, i) => i);
    while (keep.length > 0) {
      if (keep.length <= open.length) {
        const shapes = shapesFor(
          keep.map((i) => notes[i]!),
          open,
          maxFret,
          maxSpan,
        );
        if (shapes.length) {
          return shapes.map((s) => {
            const full: (Placed | null)[] = notes.map(() => null);
            keep.forEach((orig, k) => (full[orig] = s.placed[k]!));
            return { ...s, placed: full };
          });
        }
      }
      // Unplayable. Drop a note no string can reach, or failing that the least certain one.
      const reachable = (p: number) => open.some((o) => p - o >= 0 && p - o <= maxFret);
      const bad = keep.findIndex((i) => !reachable(notes[i]!.pitch));
      const drop =
        bad >= 0
          ? bad
          : keep.reduce((m, i, k) => (notes[i]!.weight < notes[keep[m]!]!.weight ? k : m), 0);
      keep.splice(drop, 1);
    }
    return [{ placed: notes.map(() => null), cost: 0, pos: null } as Shape];
  });

  // Shortest path. `hand` remembers where the hand was through open-string chords.
  let prev: { cost: number; hand: number | null }[] = [];
  const back: number[][] = [];
  layers.forEach((shapes, t) => {
    const cur: { cost: number; hand: number | null }[] = [];
    back[t] = [];
    shapes.forEach((s, j) => {
      if (t === 0) {
        cur[j] = { cost: s.cost, hand: s.pos };
        back[t]![j] = -1;
        return;
      }
      let best = Infinity;
      let from = 0;
      prev.forEach((p, i) => {
        let move = 0;
        if (p.hand !== null) {
          if (s.pos !== null) {
            // Reaching one fret over is easy. Shifting further is not.
            const d = Math.min(Math.abs(s.pos - p.hand), 12);
            move = d <= 1 ? d * 0.15 : 0.15 + (d - 1) * 0.9;
          }
          // Dropping to a lone open string from up the neck breaks the line.
          else if (p.hand > 3) move = 0.5 + (p.hand - 3) * 0.3;
        }
        const c = p.cost + move;
        if (c < best) {
          best = c;
          from = i;
        }
      });
      cur[j] = { cost: best + s.cost, hand: s.pos ?? prev[from]!.hand };
      back[t]![j] = from;
    });
    prev = cur;
  });

  const result: (Placed | null)[][] = new Array(layers.length);
  if (!layers.length) return result;
  let j = prev.reduce((m, p, i) => (p.cost < prev[m]!.cost ? i : m), 0);
  for (let t = layers.length - 1; t >= 0; t--) {
    result[t] = layers[t]![j]!.placed;
    j = back[t]![j]!;
  }
  return result;
}
