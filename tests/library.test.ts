import 'fake-indexeddb/auto';
import * as alphaTab from '@coderline/alphatab';
import { beforeEach, describe, expect, it } from 'vitest';
import { Library } from '../src/library/db';
import { openTabFile, playOrder } from '../src/library/import-tab';
import { toAlphaTab, toGuitarPro } from '../src/player/to-alphatab';
import { createScore, type Technique } from '../src/domain/score';
import { partScore, songFromScores, validateSong, type Song } from '../src/domain/song';
import { STANDARD } from '../src/domain/tuning';
import Dexie from 'dexie';
import { setDuration, setFret, toggleTechnique, toggleTie } from '../src/editor/commands';
import type { Doc } from '../src/library/types';

const must = (r: ReturnType<typeof setFret>) => {
  if (!r.ok) throw new Error(r.reason);
  return r.score;
};
function sample() {
  let s = createScore({
    title: 'He said "hi" \\ {x} | y',
    artist: 'Pat',
    capo: 2,
    tuning: [63, 58, 54, 49, 44, 39],
  });
  s = must(setDuration(s, { bar: 0, beat: 0, string: 1 }, { value: 4, dots: 1 }));
  s = must(setFret(s, { bar: 0, beat: 0, string: 6 }, 3));
  s = must(setFret(s, { bar: 0, beat: 0, string: 2 }, 12));
  s = must(toggleTie(s, { bar: 0, beat: 1, string: 6 }));
  s = must(setDuration(s, { bar: 1, beat: 0, string: 1 }, { value: 4, dots: 0 }));
  s = must(setDuration(s, { bar: 1, beat: 0, string: 1 }, { value: 8, dots: 0, tuplet: 3 }));
  s = must(setFret(s, { bar: 1, beat: 0, string: 1 }, 0));
  return songFromScores([s]);
}
const doc = (): Doc => ({
  score: sample(),
  recordingSync: [{ bar: 0, timeMs: 500 }],
  videoSync: [],
});

describe('Guitar Pro round trip', () => {
  it('keeps notes, rhythm, tuning, capo and title', () => {
    const s = sample();
    const f = openTabFile(toGuitarPro(s));
    const back = f.read([f.tracks[0]!.index]).song;
    expect(validateSong(back)).toEqual([]);
    expect(back).toEqual({ ...s, tempoBpm: 100 });
  });
  it('keeps two guitars apart', () => {
    const one = sample().parts[0]!;
    const two = { ...one, name: 'Lead', capo: 0, tuning: STANDARD, bars: [...one.bars].reverse() };
    const s: Song = { ...sample(), parts: [{ ...one, name: 'Rhythm' }, two] };
    expect(validateSong(s)).toEqual([]);
    const f = openTabFile(toGuitarPro(s));
    expect(f.tracks.map((t) => t.name)).toEqual(['Rhythm', 'Lead']);
    expect(f.read(f.tracks.map((t) => t.index)).song).toEqual(s);
  });
  it('renders every technique', () => {
    for (const t of [
      'hammer',
      'slide',
      'bend',
      'vibrato',
      'palmMute',
      'letRing',
      'dead',
    ] as Technique[]) {
      const s = songFromScores([
        must(toggleTechnique(partScore(sample(), 0), { bar: 0, beat: 0, string: 2 }, t)),
      ]);
      expect(() => toAlphaTab(s, new alphaTab.Settings()), t).not.toThrow();
    }
  });
  it('refuses files that are not tabs', () => {
    expect(() => openTabFile(new TextEncoder().encode('hello'))).toThrow();
  });
});

it('writes out repeats and endings in played order', () => {
  const s = alphaTab.importer.ScoreLoader.loadAlphaTex(
    '\\ro r.1 | \\ae 1 \\rc 2 r.1 | \\ae 2 r.1 | r.1',
  );
  expect(playOrder(s.masterBars)).toEqual([0, 1, 0, 2, 3]);
});

describe('library', () => {
  let db: Library;
  let n = 0;
  beforeEach(() => {
    db = new Library(`test-${n++}`);
  });
  it('saves, deletes and restores', async () => {
    const t = await db.create(doc(), { audio: { name: 'a.mp3', blob: new Blob(['x']) } });
    expect(await db.list()).toHaveLength(1);
    await db.remove(t.id);
    expect(await db.list()).toHaveLength(0);
    await db.restore(t.id);
    expect(await db.list()).toHaveLength(1);
    await db.remove(t.id);
    await db.purge(Date.now() + 1);
    expect(await db.tabs.count()).toBe(0);
    expect(await db.audio.count()).toBe(0);
  });
  it('keeps audio that a copy still uses', async () => {
    const t = await db.create(doc(), { audio: { name: 'a.mp3', blob: new Blob(['x']) } });
    await db.duplicate(t.id);
    await db.remove(t.id);
    await db.purge(Date.now() + 1);
    expect(await db.audio.count()).toBe(1);
  });
  it('limits stored versions', async () => {
    for (let i = 0; i < 20; i++) await db.snapshot('a', doc());
    expect(await db.versions.count()).toBe(15);
  });
  it('restores a backup into another library, and never overwrites', async () => {
    const t = await db.create(doc());
    const text = await (await db.exportBackup(null, true)).text();
    const other = new Library(`test-${n++}`);
    expect(await other.importBackup(text)).toEqual({ added: 1, skipped: [] });
    expect((await other.list())[0]!.doc.score).toEqual(t.doc.score);
    await other.importBackup(text);
    expect(await other.list()).toHaveLength(2);
  });
  it('rejects files that are not backups and skips damaged tabs', async () => {
    await expect(db.importBackup('nope')).rejects.toThrow('not a Tab-y backup');
    await expect(db.importBackup('{"format":"other"}')).rejects.toThrow('not a Tab-y backup');
    const r = await db.importBackup(
      '{"format":"tab-y-backup","version":1,"tabs":[{"id":"1","title":"Bad","doc":{"score":{}}}]}',
    );
    expect(r.added).toBe(0);
    expect(r.skipped).toHaveLength(1);
  });
  it('upgrades tabs, versions and draft settings saved by version 0.1', async () => {
    const name = `test-${n++}`;
    const old = new Dexie(name);
    old.version(1).stores({
      tabs: 'id, updatedAt, deletedAt, audioId',
      audio: 'id',
      hearings: 'id',
      versions: '++id, tabId, savedAt',
    });
    const v1 = partScore(sample(), 0);
    const draft = {
      tempoBpm: 96,
      timeSig: [4, 4],
      beatShift: 1,
      grid: 'eighth',
      sensitivity: 0.7,
      tuning: v1.tuning,
      capo: 2,
    };
    const oldDoc = { score: v1, recordingSync: [{ bar: 0, timeMs: 500 }], videoSync: [], draft };
    await old
      .table('tabs')
      .add({ id: 'a', title: v1.title, artist: 'Pat', createdAt: 1, updatedAt: 2, doc: oldDoc });
    await old.table('versions').add({ tabId: 'a', savedAt: 1, doc: oldDoc });
    old.close();

    const now = new Library(name);
    const t = (await now.list())[0]!;
    expect(validateSong(t.doc.score)).toEqual([]);
    expect(t.doc.score.parts).toHaveLength(1);
    expect(t.doc.score.parts[0]!.bars).toEqual(v1.bars);
    expect(t.doc.recordingSync).toEqual(oldDoc.recordingSync);
    expect(t.doc.draft).toEqual({
      tempoBpm: 96,
      timeSig: [4, 4],
      beatShift: 1,
      grid: 'eighth',
      sensitivity: 0.7,
      parts: [{ tuning: v1.tuning, capo: 2 }],
      center: 'out',
      swap: false,
    });
    expect(validateSong((await now.versions.toArray())[0]!.doc.score)).toEqual([]);
  });
  it('opens backups made by version 0.1', async () => {
    const v1 = partScore(sample(), 0);
    const text = JSON.stringify({
      format: 'tab-y-backup',
      version: 1,
      tabs: [{ id: 'z', title: 'x', doc: { score: v1 } }],
    });
    expect(await db.importBackup(text)).toEqual({ added: 1, skipped: [] });
    expect((await db.list())[0]!.doc.score.parts[0]!.bars).toEqual(v1.bars);
  });
});
