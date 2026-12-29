/** Runs the pipeline over a folder of songs. Usage: npm run bench -- [folder] [name filter] [focus] */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { hear } from '../src/transcribe/hear';
import { estimateTempo, tempoCandidates } from '../src/transcribe/beats';
import { stereoWidthDb } from '../src/transcribe/focus';
import { guessTuning } from '../src/transcribe/tuning-guess';
import { layoutDraft } from '../src/transcribe/layout';
import { openModel } from '../src/transcribe/session';
import type { Focus } from '../src/transcribe/types';
import { partScore, upgradeSong, validateSong } from '../src/domain/song';
import { compareScores } from './compare';

const [folder = 'Sample_Songs', filter = '', focusArg = 'mix'] = process.argv.slice(2);
const files = readdirSync(folder).filter(
  (f) => /\.(mp3|m4a|wav|flac|ogg)$/i.test(f) && f.includes(filter),
);
const run = await openModel(new Uint8Array(readFileSync('public/models/basic-pitch.onnx')));
mkdirSync('bench/out', { recursive: true });
for (const f of files) {
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', join(folder, f), '-ar', '22050', '-ac', '2', '-f', 'f32le', '-'],
    { maxBuffer: 1 << 30 },
  );
  const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const l = new Float32Array(all.length / 2);
  const r = new Float32Array(all.length / 2);
  for (let i = 0; i < l.length; i++) [l[i], r[i]] = [all[2 * i]!, all[2 * i + 1]!];
  const t0 = performance.now();
  const h = await hear([l, r], focusArg as Focus, run);
  const seconds = (performance.now() - t0) / 1000;
  const g = guessTuning(h.notes);
  const tempoBpm = estimateTempo(h.envelope, h.envelopeRate);
  const t1 = performance.now();
  const out = layoutDraft(
    h,
    {
      tempoBpm,
      timeSig: [4, 4],
      beatShift: 0,
      grid: 'sixteenth',
      sensitivity: 0.5,
      parts: Array.from({ length: focusArg === 'split' ? 2 : 1 }, () => ({
        tuning: g.preset.pitches,
        capo: 0,
      })),
      center: 'out',
      swap: false,
    },
    { title: basename(f), artist: '' },
  );
  const notes = out.song.parts
    .flatMap((p) => p.bars)
    .flatMap((b) => b.beats.flatMap((x) => x.notes.filter((n) => !n.tie)));
  const frets = notes.map((n) => n.fret).sort((a, b) => a - b);
  const low = h.notes.filter((n) => n.pitch < 40).length / h.notes.length;
  writeFileSync(`bench/out/${f}.${focusArg}.json`, JSON.stringify(out.song));
  const truth = `bench/truth/${f}.json`;
  console.log(
    JSON.stringify({
      song: f.slice(0, 24),
      sec: +seconds.toFixed(0),
      layoutMs: Math.round(performance.now() - t1),
      width: +stereoWidthDb(l, r).toFixed(0),
      heard: h.notes.length,
      belowE2: +low.toFixed(2),
      placed: notes.length,
      unplayable: out.unplayable,
      tuning: `${g.preset.id} ${g.share.toFixed(2)} vs ${g.runnerUp.preset.id} ${g.runnerUp.share.toFixed(2)}`,
      bpm: tempoCandidates(h.envelope, h.envelopeRate),
      scoreBpm: out.song.tempoBpm,
      bars: out.song.parts[0]!.bars.length,
      fretMed: frets[frets.length >> 1],
      fret90: frets[Math.floor(frets.length * 0.9)],
      open: +(notes.filter((n) => n.fret === 0).length / notes.length).toFixed(2),
      unsure: +(notes.filter((n) => (n.confidence ?? 1) < 0.4).length / notes.length).toFixed(2),
      problems: validateSong(out.song).length,
      ...(existsSync(truth)
        ? {
            truth: compareScores(
              partScore(out.song, 0),
              partScore(upgradeSong(JSON.parse(readFileSync(truth, 'utf8'))), 0),
            ),
          }
        : {}),
    }),
  );
}
