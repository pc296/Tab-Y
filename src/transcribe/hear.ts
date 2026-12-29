import { activationsToNotes, detectActivations, MODEL_RATE, type RunWindow } from './basic-pitch';
import { attackEnvelope, ENVELOPE_HOP } from './beats';
import { applyFocus } from './focus';
import { joinRingingNotes } from './restrike';
import { mergeChannels, sideOf } from './stereo';
import type { Focus, Hearing, NoteSide, RawNote } from './types';

type Progress = (fraction: number) => void;

async function listen(
  mono: Float32Array,
  run: RunWindow,
  onProgress?: Progress,
  cancelled?: () => boolean,
) {
  const act = await detectActivations(mono, run, onProgress, cancelled);
  // Thresholds sit below the reference defaults. The sensitivity control filters afterwards.
  const found = activationsToNotes(act, {
    onsetThreshold: 0.4,
    frameThreshold: 0.28,
    minFrames: 7,
  });
  return joinRingingNotes(found, mono, MODEL_RATE);
}

/** Audio at 22,050 Hz in, everything the model heard out. */
export async function hear(
  channels: Float32Array[],
  focus: Focus,
  run: RunWindow,
  onProgress?: Progress,
  cancelled?: () => boolean,
): Promise<Hearing> {
  const [l, r] = channels;
  let notes: RawNote[];
  if (focus === 'split' && l && r) {
    // Each guitar is clearer in its own channel than in the mix.
    const a = await listen(l, run, (f) => onProgress?.(f * 0.47), cancelled);
    const b = await listen(r, run, (f) => onProgress?.(0.47 + f * 0.47), cancelled);
    notes = mergeChannels(a, b).map((n) => ({ ...n, side: sideOf(n, l, r, MODEL_RATE) }));
  } else {
    const mono = applyFocus(channels, focus === 'split' ? 'mix' : focus);
    notes = await listen(mono, run, (f) => onProgress?.(f * 0.95), cancelled);
  }
  // Beats come from the full mix, where drums and strumming are clearest.
  const mix = applyFocus(channels, 'mix');
  const envelope = attackEnvelope(mix, MODEL_RATE);
  onProgress?.(1);
  return {
    notes,
    envelope,
    envelopeRate: MODEL_RATE / ENVELOPE_HOP,
    durationS: mix.length / MODEL_RATE,
    focus,
  };
}

/** Two recordings of one song, one guitar in each, starting together. */
export async function hearPair(
  first: Float32Array[],
  second: Float32Array[],
  run: RunWindow,
  onProgress?: Progress,
): Promise<Hearing> {
  const a = applyFocus(first, 'mix');
  const b = applyFocus(second, 'mix');
  const n = Math.max(a.length, b.length);
  const pad = (x: Float32Array) => {
    const y = new Float32Array(n);
    y.set(x);
    return y;
  };
  const tag = (side: NoteSide) => (x: RawNote) => ({ ...x, side });
  const left = (await listen(a, run, (f) => onProgress?.(f * 0.47))).map(tag('left'));
  const right = (await listen(b, run, (f) => onProgress?.(0.47 + f * 0.47))).map(tag('right'));
  const mix = applyFocus([pad(a), pad(b)], 'mix');
  const envelope = attackEnvelope(mix, MODEL_RATE);
  onProgress?.(1);
  return {
    notes: [...left, ...right].sort((x, y) => x.startS - y.startS || x.pitch - y.pitch),
    envelope,
    envelopeRate: MODEL_RATE / ENVELOPE_HOP,
    durationS: n / MODEL_RATE,
    focus: 'split',
  };
}

/** Replace what one guitar plays with notes heard in its own recording. */
export function replaceSide(h: Hearing, notes: RawNote[], side: 'left' | 'right'): Hearing {
  const other: NoteSide = side === 'left' ? 'right' : 'left';
  const kept = h.notes.flatMap((n): RawNote[] =>
    // Untagged notes belong to the guitar that was there before.
    n.side === undefined || n.side === other || n.side === 'both' ? [{ ...n, side: other }] : [],
  );
  return {
    ...h,
    focus: 'split',
    notes: [...kept, ...notes.map((n) => ({ ...n, side }))].sort((x, y) => x.startS - y.startS),
  };
}
