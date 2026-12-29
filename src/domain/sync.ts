/** Links bars to moments in a recording or video. */
export interface SyncPoint {
  /** Zero-based bar index. The point marks where that bar starts. */
  bar: number;
  timeMs: number;
}

/** Sorted, one per bar, and always moving forward in time. */
export function tidySync(points: SyncPoint[]): SyncPoint[] {
  const byBar = new Map<number, SyncPoint>();
  for (const p of points)
    if (Number.isFinite(p.timeMs) && p.bar >= 0)
      byBar.set(p.bar, { bar: p.bar, timeMs: Math.round(p.timeMs) });
  const sorted = [...byBar.values()].sort((a, b) => a.bar - b.bar);
  const out: SyncPoint[] = [];
  for (const p of sorted) if (!out.length || p.timeMs > out[out.length - 1]!.timeMs) out.push(p);
  return out;
}

/** Where a new tap conflicts with existing points, the tap wins. */
export function putSync(points: SyncPoint[], p: SyncPoint): SyncPoint[] {
  const kept = points.filter(
    (q) => (q.bar < p.bar && q.timeMs < p.timeMs) || (q.bar > p.bar && q.timeMs > p.timeMs),
  );
  return tidySync([...kept, p]);
}

export function shiftSync(points: SyncPoint[], byMs: number): SyncPoint[] {
  return points.map((p) => ({ ...p, timeMs: Math.round(p.timeMs + byMs) }));
}

/** Start time of a bar, reading between points. Null without enough information. */
export function barTimeMs(points: SyncPoint[], bar: number, barMs: number): number | null {
  if (!points.length) return null;
  let i = points.findIndex((p) => p.bar > bar) - 1;
  if (i === -2) i = points.length - 1;
  if (i < 0) return points[0]!.timeMs - (points[0]!.bar - bar) * barMs;
  const a = points[i]!;
  const b = points[i + 1];
  if (!b) return a.timeMs + (bar - a.bar) * barMs;
  return a.timeMs + ((bar - a.bar) / (b.bar - a.bar)) * (b.timeMs - a.timeMs);
}

/** Keep points on the right bars after bars are added or removed. */
export function shiftSyncBars(points: SyncPoint[], atBar: number, delta: 1 | -1): SyncPoint[] {
  return points
    .filter((p) => !(delta === -1 && p.bar === atBar))
    .map((p) => (p.bar >= atBar ? { ...p, bar: p.bar + delta } : p));
}
