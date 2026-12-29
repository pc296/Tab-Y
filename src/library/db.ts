import Dexie, { type EntityTable } from 'dexie';
import { upgradeSong, validateSong } from '../domain/song';
import { tidySync } from '../domain/sync';
import type { DraftSettings } from '../transcribe/types';
import type { AudioRecord, Doc, HearingRecord, TabRecord, VersionRecord } from './types';

/** Brings a tab saved by an earlier version up to date. Safe to run twice. */
export function upgradeDoc(doc: Doc): Doc {
  const out: Doc = { ...doc, score: upgradeSong(doc.score) };
  const old = doc.draft as
    (Partial<DraftSettings> & { tuning?: number[]; capo?: number }) | undefined;
  if (old && !old.parts) {
    const { tuning, capo, ...rest } = old;
    out.draft = {
      ...(rest as Omit<DraftSettings, 'parts' | 'center' | 'swap'>),
      parts: [{ tuning: tuning ?? out.score.parts[0]!.tuning, capo: capo ?? 0 }],
      center: 'out',
      swap: false,
    };
  }
  return out;
}

const KEEP_VERSIONS = 15;
const BACKUP_FORMAT = 'tab-y-backup';

export class Library extends Dexie {
  tabs!: EntityTable<TabRecord, 'id'>;
  audio!: EntityTable<AudioRecord, 'id'>;
  hearings!: EntityTable<HearingRecord, 'id'>;
  versions!: EntityTable<VersionRecord, 'id'>;

  constructor(name = 'tab-y') {
    super(name);
    // Never change a published version. Add the next one with an upgrade step.
    this.version(1).stores({
      tabs: 'id, updatedAt, deletedAt, audioId',
      audio: 'id',
      hearings: 'id',
      versions: '++id, tabId, savedAt',
    });
    // Version 2: a tab can hold two guitars.
    this.version(2).upgrade(async (tx) => {
      const up = (r: { doc: Doc }) => {
        r.doc = upgradeDoc(r.doc);
      };
      await tx.table<TabRecord>('tabs').toCollection().modify(up);
      await tx.table<VersionRecord>('versions').toCollection().modify(up);
    });
  }

  async list(): Promise<TabRecord[]> {
    const all = await this.tabs.orderBy('updatedAt').reverse().toArray();
    return all.filter((t) => !t.deletedAt);
  }

  async create(
    doc: Doc,
    extra: { audio?: { name: string; blob: Blob }; hearing?: Omit<HearingRecord, 'id'> } = {},
  ): Promise<TabRecord> {
    const now = Date.now();
    const rec: TabRecord = {
      id: crypto.randomUUID(),
      title: doc.score.title,
      artist: doc.score.artist,
      createdAt: now,
      updatedAt: now,
      doc,
    };
    await this.transaction('rw', this.tabs, this.audio, this.hearings, async () => {
      if (extra.audio) {
        rec.audioId = crypto.randomUUID();
        await this.audio.add({ id: rec.audioId, ...extra.audio });
      }
      if (extra.hearing) await this.hearings.add({ id: rec.id, ...extra.hearing });
      await this.tabs.add(rec);
    });
    return rec;
  }

  async saveDoc(id: string, doc: Doc): Promise<void> {
    await this.tabs.update(id, {
      doc,
      title: doc.score.title,
      artist: doc.score.artist,
      updatedAt: Date.now(),
    });
  }

  async saveHearing(rec: HearingRecord): Promise<void> {
    await this.hearings.put(rec);
  }

  /** Keep a copy to go back to. Called when an editing session starts. */
  async snapshot(tabId: string, doc: Doc): Promise<void> {
    await this.versions.add({ tabId, savedAt: Date.now(), doc });
    const ids = await this.versions.where('tabId').equals(tabId).primaryKeys();
    if (ids.length > KEEP_VERSIONS) await this.versions.bulkDelete(ids.slice(0, -KEEP_VERSIONS));
  }

  async attachAudio(tabId: string, file: { name: string; blob: Blob }): Promise<string> {
    const id = crypto.randomUUID();
    await this.transaction('rw', this.tabs, this.audio, async () => {
      await this.audio.add({ id, ...file });
      await this.tabs.update(tabId, { audioId: id });
    });
    await this.dropUnusedAudio();
    return id;
  }

  async duplicate(id: string): Promise<TabRecord | undefined> {
    const t = await this.tabs.get(id);
    if (!t) return undefined;
    const now = Date.now();
    const title = `${t.title} (copy)`;
    const copy: TabRecord = {
      ...structuredClone(t),
      id: crypto.randomUUID(),
      title,
      createdAt: now,
      updatedAt: now,
    };
    copy.doc.score.title = title;
    await this.tabs.add(copy);
    const h = await this.hearings.get(id);
    if (h) await this.hearings.add({ ...h, id: copy.id });
    return copy;
  }

  async remove(id: string): Promise<void> {
    await this.tabs.update(id, { deletedAt: Date.now() });
  }

  async restore(id: string): Promise<void> {
    await this.tabs
      .where('id')
      .equals(id)
      .modify((t) => {
        delete t.deletedAt;
      });
  }

  /** Empties what was deleted before the given time. */
  async purge(before: number): Promise<void> {
    const gone = (await this.tabs.toArray()).filter((t) => t.deletedAt && t.deletedAt < before);
    for (const t of gone) {
      await this.tabs.delete(t.id);
      await this.hearings.delete(t.id);
      await this.versions.where('tabId').equals(t.id).delete();
    }
    if (gone.length) await this.dropUnusedAudio();
  }

  private async dropUnusedAudio(): Promise<void> {
    const used = new Set((await this.tabs.toArray()).map((t) => t.audioId));
    const ids = (await this.audio.toCollection().primaryKeys()).filter((k) => !used.has(k));
    await this.audio.bulkDelete(ids);
  }

  async exportBackup(ids: string[] | null, withAudio: boolean): Promise<Blob> {
    const tabs = (await this.list()).filter((t) => !ids || ids.includes(t.id));
    const audio: { id: string; name: string; type: string; data: string }[] = [];
    if (withAudio)
      for (const id of new Set(tabs.flatMap((t) => (t.audioId ? [t.audioId] : [])))) {
        const a = await this.audio.get(id);
        if (a) audio.push({ id, name: a.name, type: a.blob.type, data: await toBase64(a.blob) });
      }
    const body = {
      format: BACKUP_FORMAT,
      version: 2,
      exportedAt: new Date().toISOString(),
      tabs,
      audio,
    };
    return new Blob([JSON.stringify(body)], { type: 'application/json' });
  }

  /** Adds tabs from a backup. Never overwrites: a tab that already exists comes in as a copy. */
  async importBackup(text: string): Promise<{ added: number; skipped: string[] }> {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('This file is not a Tab-y backup.');
    }
    const b = data as {
      format?: string;
      version?: number;
      tabs?: TabRecord[];
      audio?: { id: string; name: string; type: string; data: string }[];
    };
    if (b?.format !== BACKUP_FORMAT || !Array.isArray(b.tabs))
      throw new Error('This file is not a Tab-y backup.');
    if (b.version !== 1 && b.version !== 2)
      throw new Error('This backup was made by a newer version of Tab-y.');
    const skipped: string[] = [];
    const audioIds = new Map<string, string>();
    let added = 0;
    for (const t of b.tabs) {
      const score = upgradeSong(t?.doc?.score);
      const problems = validateSong(score);
      if (problems.length) {
        skipped.push(`${String(t?.title ?? 'Untitled')}: ${problems[0]}`);
        continue;
      }
      const rec: TabRecord = {
        id: (await this.tabs.get(String(t.id))) ? crypto.randomUUID() : String(t.id),
        title: score.title,
        artist: score.artist,
        createdAt: Number(t.createdAt) || Date.now(),
        updatedAt: Number(t.updatedAt) || Date.now(),
        doc: {
          score,
          recordingSync: tidySync(t.doc.recordingSync ?? []),
          videoSync: tidySync(t.doc.videoSync ?? []),
        },
      };
      if (typeof t.videoId === 'string' && /^[\w-]{11}$/.test(t.videoId)) rec.videoId = t.videoId;
      const a = b.audio?.find((x) => x.id === t.audioId);
      if (a) {
        let id = audioIds.get(a.id);
        if (!id) {
          id = crypto.randomUUID();
          await this.audio.add({ id, name: String(a.name), blob: fromBase64(a.data, a.type) });
          audioIds.set(a.id, id);
        }
        rec.audioId = id;
      }
      await this.tabs.add(rec);
      added++;
    }
    return { added, skipped };
  }
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(s: string, type: string): Blob {
  return new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))], { type });
}

export const library = new Library();
