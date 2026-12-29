import { activationsToNotes, detectActivations, MODEL_RATE, type RunWindow } from './basic-pitch';
import { attackEnvelope, ENVELOPE_HOP } from './beats';
import { applyFocus } from './focus';
import { joinRingingNotes } from './restrike';
import type { Focus, Hearing } from './types';

/** Audio at 22,050 Hz in, everything the model heard out. */
export async function hear(
  channels: Float32Array[],
  focus: Focus,
  run: RunWindow,
  onProgress?: (fraction: number) => void,
  cancelled?: () => boolean,
): Promise<Hearing> {
  const mono = applyFocus(channels, focus);
  const act = await detectActivations(mono, run, (f) => onProgress?.(f * 0.95), cancelled);
  // Thresholds sit below the reference defaults. The sensitivity control filters afterwards.
  const found = activationsToNotes(act, {
    onsetThreshold: 0.4,
    frameThreshold: 0.28,
    minFrames: 7,
  });
  const notes = joinRingingNotes(found, mono, MODEL_RATE);
  // Beats come from the full mix, where drums and strumming are clearest.
  const mix = focus === 'mix' ? mono : applyFocus(channels, 'mix');
  const envelope = attackEnvelope(mix, MODEL_RATE);
  onProgress?.(1);
  return {
    notes,
    envelope,
    envelopeRate: MODEL_RATE / ENVELOPE_HOP,
    durationS: mono.length / MODEL_RATE,
    focus,
  };
}
