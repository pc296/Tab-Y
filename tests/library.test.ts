import 'fake-indexeddb/auto';
import * as alphaTab from '@coderline/alphatab';
import { beforeEach, describe, expect, it } from 'vitest';
import { Library } from '../src/library/db';
import { openTabFile, playOrder } from '../src/library/import-tab';
import { toAlphaTab, toGuitarPro } from '../src/player/to-alphatab';
import { createScore, validateScore, type Technique } from '../src/domain/score';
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
  return s;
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
    const back = f.read(f.tracks[0]!.index).score;
    expect(validateScore(back)).toEqual([]);
    expect(back).toMatchObject({ title: s.title, artist: 'Pat', capo: 2, tuning: s.tuning });
    expect(back.bars).toEqual(s.bars);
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
      const s = must(toggleTechnique(sample(), { bar: 0, beat: 0, string: 2 }, t));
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
});
