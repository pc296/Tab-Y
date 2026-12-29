/** Scores the pipeline on generated guitar with a known answer. Usage: npx tsx bench/synthetic.ts */
import { readFileSync } from 'node:fs';
import { STANDARD } from '../src/domain/tuning';
import { cleanNotes } from '../src/transcribe/clean';
import { hear } from '../src/transcribe/hear';
import { openModel } from '../src/transcribe/session';
import { arpeggioSong, renderPlucks, type Pluck } from '../tests/synth';

const run = await openModel(new Uint8Array(readFileSync('public/models/basic-pitch.onnx')));
const CHORDS = [
  [43, 47, 50, 55, 59, 67],
  [40, 47, 52, 55, 59, 64],
  [48, 52, 55, 60, 64],
  [50, 57, 62, 66],
];
const strum = (dur: number, beats: number[]) =>
  CHORDS.flatMap((c, b) =>
    beats.flatMap((beat) =>
      c.map((pitch, i): Pluck => ({ t: 0.4 + (b * 4 + beat) * 0.6 + i * 0.008, dur, pitch })),
    ),
  );
const picking = CHORDS.flatMap((c, b) =>
  Array.from({ length: 8 }, (_, k): Pluck => ({
    t: 0.4 + b * 2.4 + k * 0.3,
    dur: 1.2,
    pitch: k % 2 ? c[2 + ((k >> 1) % (c.length - 2))]! : c[k % 4 ? 1 : 0]!,
  })),
);
const patterns: [string, Pluck[]][] = [
  ['arpeggios', arpeggioSong()],
  ['ringing strums', strum(0.6, [0, 1, 1.5, 2, 3, 3.5])],
  ['short strums', strum(0.29, [0, 1, 1.5, 2, 3, 3.5])],
  ['held chords', strum(2.2, [0])],
  ['fingerpicking', picking],
];
let total = 0;
for (const [name, song] of patterns) {
  const end = Math.max(...song.map((p) => p.t + p.dur)) + 0.5;
  const got = cleanNotes(
    (await hear([renderPlucks([...song], end)], 'mix', run)).notes,
    STANDARD,
    0,
    0.5,
  );
  const used = new Set<number>();
  const hits = got.filter((n) => {
    const i = song.findIndex(
      (p, k) => !used.has(k) && p.pitch === n.pitch && Math.abs(p.t - n.startS) < 0.06,
    );
    if (i >= 0) used.add(i);
    return i >= 0;
  }).length;
  const p = hits / got.length;
  const r = hits / song.length;
  total += (2 * p * r) / (p + r);
  console.log(
    name,
    `precision ${p.toFixed(2)} recall ${r.toFixed(2)} F1 ${((2 * p * r) / (p + r)).toFixed(2)}`,
  );
}
console.log(`mean F1 ${(total / patterns.length).toFixed(2)}`);
