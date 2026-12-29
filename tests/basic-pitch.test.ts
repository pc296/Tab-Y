import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import {
  activationsToNotes,
  detectActivations,
  type RunWindow,
} from '../src/transcribe/basic-pitch';
import { openModel } from '../src/transcribe/session';
import type { RawNote } from '../src/transcribe/types';
import { arpeggioSong, renderPlucks } from './synth';
import golden from './fixtures/arpeggio-reference.json';

let run: RunWindow;
beforeAll(async () => {
  run = await openModel(new Uint8Array(readFileSync('public/models/basic-pitch.onnx')));
});

it('matches the reference Python implementation note for note', async () => {
  const audio = renderPlucks(arpeggioSong(), 20.4);
  const notes = activationsToNotes(await detectActivations(audio, run));
  const by = (a: RawNote, b: RawNote) => a.pitch - b.pitch || a.startS - b.startS;
  const ref = (golden as [number, number, number, number][])
    .map(([startS, endS, pitch, amp]) => ({ startS, endS, pitch, amp }))
    .sort(by);
  notes.sort(by);
  expect(notes.length).toBe(ref.length);
  ref.forEach((r, i) => {
    expect(notes[i]!.pitch).toBe(r.pitch);
    expect(notes[i]!.startS).toBeCloseTo(r.startS, 2);
    expect(notes[i]!.endS).toBeCloseTo(r.endS, 2);
    expect(notes[i]!.amp).toBeCloseTo(r.amp, 2);
  });
});

it('finds the played notes', async () => {
  const song = arpeggioSong();
  const notes = activationsToNotes(await detectActivations(renderPlucks(song, 20.4), run));
  const hit = song.filter((p) =>
    notes.some((n) => n.pitch === p.pitch && Math.abs(n.startS - p.t) < 0.05),
  );
  expect(hit.length / song.length).toBeGreaterThan(0.95);
});

it('stops when cancelled', async () => {
  await expect(
    detectActivations(new Float32Array(90000), run, undefined, () => true),
  ).rejects.toThrow('Cancelled');
});
