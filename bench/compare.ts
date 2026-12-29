import { barTicks, beatStartTicks, notePitch, type TabScore } from '../src/domain/score';

interface Hit {
  tick: number;
  pitch: number;
  string: number;
  fret: number;
}

function strikes(s: TabScore): Hit[] {
  let at = 0;
  return s.bars.flatMap((b) => {
    const start = at;
    at += barTicks(b.timeSig);
    return b.beats.flatMap((x, i) =>
      x.notes
        .filter((n) => !n.tie)
        .map((n) => ({
          tick: start + beatStartTicks(b, i),
          pitch: notePitch(s, n),
          string: n.string,
          fret: n.fret,
        })),
    );
  });
}

/** Precision, recall and F1 for pitch, and for exact string and fret. Same bar numbering assumed. */
export function compareScores(draft: TabScore, truth: TabScore, tolerance = 120) {
  const a = strikes(draft);
  const b = strikes(truth);
  const f1 = (same: (x: Hit, y: Hit) => boolean) => {
    const used = new Set<number>();
    let hits = 0;
    for (const x of a) {
      const j = b.findIndex(
        (y, k) => !used.has(k) && Math.abs(x.tick - y.tick) <= tolerance && same(x, y),
      );
      if (j >= 0) {
        used.add(j);
        hits++;
      }
    }
    const precision = a.length ? hits / a.length : 0;
    const recall = b.length ? hits / b.length : 0;
    return { precision, recall, f1: hits ? (2 * precision * recall) / (precision + recall) : 0 };
  };
  return {
    pitch: f1((x, y) => x.pitch === y.pitch),
    tab: f1((x, y) => x.string === y.string && x.fret === y.fret),
  };
}
