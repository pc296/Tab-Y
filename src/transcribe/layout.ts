/** Turn heard notes into bars, beats, strings and frets. */
import {
  SCHEMA_VERSION,
  durationTicks,
  normalizeTies,
  splitTicks,
  type Bar,
  type Beat,
  type TabNote,
  type TabScore,
} from '../domain/score';
import type { SyncPoint } from '../domain/sync';
import { assignFingering } from '../fingering/assign';
import { extendBeats, medianTempo, trackBeats } from './beats';
import { cleanNotes } from './clean';
import type { DraftSettings, Hearing, RawNote } from './types';

interface Meter {
  beatsPerBar: number;
  slotsPerBeat: number;
  slotTicks: number;
}

export function meterFor(sig: [number, number], grid: DraftSettings['grid']): Meter {
  const compound = sig[1] === 8 && sig[0] % 3 === 0;
  const beatsPerBar = compound ? sig[0] / 3 : sig[0];
  const beatTicks = compound ? 1440 : 3840 / sig[1];
  if (compound) {
    const slotTicks = grid === 'eighth' ? 480 : 240;
    return { beatsPerBar, slotsPerBeat: beatTicks / slotTicks, slotTicks };
  }
  const slotTicks = grid === 'triplet' ? 320 : grid === 'eighth' ? 480 : 240;
  return { beatsPerBar, slotsPerBeat: Math.max(1, beatTicks / slotTicks), slotTicks };
}

export interface Layout {
  score: TabScore;
  sync: SyncPoint[];
  /** Notes heard but left out because no hand shape fits them. */
  unplayable: number;
}

export function layoutDraft(
  hearing: Hearing,
  st: DraftSettings,
  meta: { title: string; artist: string },
): Layout {
  const m = meterFor(st.timeSig, st.grid);
  const heard = cleanNotes(hearing.notes, st.tuning, st.capo, st.sensitivity);
  let beats = trackBeats(hearing.envelope, hearing.envelopeRate, st.tempoBpm);
  beats = extendBeats(beats, hearing.durationS, st.tempoBpm);

  // Choose which beat starts a bar, then let the user nudge it.
  const auto = findDownbeat(heard, beats, m.beatsPerBar);
  const shift = (((auto + st.beatShift) % m.beatsPerBar) + m.beatsPerBar) % m.beatsPerBar;
  if (shift > 0) {
    // Fill the pickup bar so bar 1 is complete.
    const step = beats[1]! - beats[0]!;
    for (let i = shift; i < m.beatsPerBar; i++) beats.unshift(beats[0]! - step);
  }

  const slotOf = (t: number): number => {
    let lo = 0;
    let hi = beats.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (beats[mid]! <= t) lo = mid;
      else hi = mid - 1;
    }
    const f = (t - beats[lo]!) / (beats[lo + 1]! - beats[lo]!);
    return Math.max(0, Math.round((lo + f) * m.slotsPerBeat));
  };

  const bySlot = new Map<number, Map<number, RawNote>>();
  for (const n of heard) {
    const s = slotOf(n.startS);
    const at = bySlot.get(s) ?? new Map<number, RawNote>();
    const old = at.get(n.pitch);
    if (!old || old.amp < n.amp) at.set(n.pitch, n);
    bySlot.set(s, at);
  }
  const slots = [...bySlot.keys()].sort((a, b) => a - b);
  const chords = slots.map((s) =>
    [...bySlot.get(s)!.values()].sort((a, b) => b.amp - a.amp).slice(0, st.tuning.length),
  );
  const placed = assignFingering(
    chords.map((c) => c.map((n) => ({ pitch: n.pitch, weight: n.amp }))),
    st.tuning,
    st.capo,
  );

  let unplayable = 0;
  const perBar = m.beatsPerBar * m.slotsPerBeat;
  const events: { slot: number; endSlot: number; notes: TabNote[] }[] = [];
  slots.forEach((slot, i) => {
    const notes: TabNote[] = [];
    let end = slot + 1;
    chords[i]!.forEach((n, k) => {
      const p = placed[i]![k];
      if (!p) {
        unplayable++;
        return;
      }
      notes.push({
        string: p.string,
        fret: p.fret,
        confidence: Math.round(n.amp * 100) / 100,
        origin: 'model',
      });
      end = Math.max(end, slotOf(n.endS));
    });
    if (notes.length)
      events.push({ slot, endSlot: end, notes: notes.sort((a, b) => a.string - b.string) });
  });

  // Start at the first bar with notes. Sync points still place it correctly in the recording.
  const skip = events.length ? Math.floor(events[0]!.slot / perBar) : 0;
  for (const e of events) {
    e.slot -= skip * perBar;
    e.endSlot -= skip * perBar;
  }

  const lastSlot = events.length ? Math.max(...events.map((e) => e.slot)) : 0;
  const barCount = Math.max(1, Math.floor(lastSlot / perBar) + 1);
  const bars: Bar[] = Array.from({ length: barCount }, () => ({
    timeSig: [...st.timeSig],
    beats: [],
  }));
  const write = (from: number, to: number, notes: TabNote[]): void => {
    let first = true;
    let at = from;
    while (at < to) {
      const bar = bars[Math.floor(at / perBar)];
      if (!bar) return;
      const inBar = at % perBar;
      const inBeat = inBar % m.slotsPerBeat;
      let len = Math.min(to - at, perBar - inBar);
      // Off-beat notes stop at the next beat so the pulse stays readable.
      if (inBeat !== 0) len = Math.min(len, m.slotsPerBeat - inBeat);
      const d = splitTicks(len * m.slotTicks)![0]!;
      const used = Math.round(durationTicks(d) / m.slotTicks);
      const beat: Beat = {
        ...d,
        notes: notes.map((n) => (first ? { ...n } : { ...n, tie: true })),
      };
      bar.beats.push(beat);
      first = false;
      at += used;
    }
  };

  let at = 0;
  events.forEach((e, i) => {
    if (e.slot > at) write(at, e.slot, []);
    const next = events[i + 1]?.slot ?? barCount * perBar;
    // Let notes ring to the next one unless there is a real silence.
    const end = next - e.endSlot >= m.slotsPerBeat ? Math.max(e.slot + 1, e.endSlot) : next;
    write(e.slot, end, e.notes);
    at = end;
  });
  write(at, barCount * perBar, []);

  const score = normalizeTies({
    schemaVersion: SCHEMA_VERSION,
    title: meta.title,
    artist: meta.artist,
    tuning: [...st.tuning],
    capo: st.capo,
    tempoBpm: clampTempo(
      medianTempo(beats) *
        (st.timeSig[1] === 8 && st.timeSig[0] % 3 === 0 ? 1.5 : st.timeSig[1] === 2 ? 2 : 1),
    ),
    bars,
  });
  const sync: SyncPoint[] = bars
    .map((_, b) => ({
      bar: b,
      timeMs: Math.round((beats[(b + skip) * m.beatsPerBar] ?? 0) * 1000),
    }))
    .filter((p, i) => i === 0 || p.timeMs > 0);
  return { score, sync, unplayable };
}

const clampTempo = (b: number) => Math.round(Math.min(300, Math.max(30, b)));

/** Bars tend to start where low notes and dense chords land. */
export function findDownbeat(notes: RawNote[], beats: number[], perBar: number): number {
  const sum = new Array<number>(perBar).fill(0);
  let b = 0;
  for (const n of notes) {
    while (b < beats.length - 1 && beats[b + 1]! <= n.startS + 0.06) b++;
    if (Math.abs(n.startS - beats[b]!) > 0.08) continue;
    sum[b % perBar]! += n.amp * (n.pitch < 52 ? 2.5 : 1);
  }
  return sum.reduce((m, v, i) => (v > sum[m]! * 1.02 ? i : m), 0);
}
