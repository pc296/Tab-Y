import { useLiveQuery } from './live-query';
import { useMemo, useRef, useState } from 'react';
import { createSong, MAX_PARTS } from '../domain/song';
import { tuningLabel } from '../domain/tuning';
import { library } from '../library/db';
import type { ImportedFile } from '../library/import-tab';
import type { TabRecord } from '../library/types';
import { TabStrip } from './TabStrip';
import { TranscribeDialog } from './TranscribeDialog';
import { useToast } from './toast';
import { download, isAudio, isBackup, message } from './util';

const ACCEPT =
  'audio/*,.mp3,.m4a,.wav,.flac,.ogg,.gp,.gp3,.gp4,.gp5,.gpx,.musicxml,.mxl,.xml,.cap,.json';

type Sort = 'updatedAt' | 'title' | 'artist';

export function LibraryPage() {
  const tabs = useLiveQuery(() => library.list());
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('updatedAt');
  const [audio, setAudio] = useState<File[]>([]);
  const [choose, setChoose] = useState<ImportedFile | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [over, setOver] = useState(false);
  const [backupAudio, setBackupAudio] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (tabs ?? []).filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q));
    return sort === 'updatedAt' ? list : [...list].sort((a, b) => a[sort].localeCompare(b[sort]));
  }, [tabs, query, sort]);

  const open = (id: string) => {
    location.hash = `#/tab/${id}`;
  };

  const importTracks = async (file: ImportedFile, tracks: number[]) => {
    const { song, notices } = file.read(tracks);
    const rec = await library.create({ score: song, recordingSync: [], videoSync: [] });
    setChoose(null);
    if (notices.length) toast({ text: notices.join(' ') });
    open(rec.id);
  };

  const take = async (files: File[]) => {
    void navigator.storage?.persist?.();
    const songs = files.filter(isAudio);
    if (songs.length) setAudio(songs);
    for (const f of files.filter((x) => !isAudio(x))) {
      try {
        if (isBackup(f)) {
          const r = await library.importBackup(await f.text());
          toast({
            text: `Added ${r.added} ${r.added === 1 ? 'tab' : 'tabs'} from the backup.${r.skipped.length ? ` Skipped ${r.skipped.length} damaged.` : ''}`,
          });
          continue;
        }
        const { openTabFile } = await import('../library/import-tab');
        let file: ImportedFile;
        try {
          file = openTabFile(new Uint8Array(await f.arrayBuffer()));
        } catch {
          throw new Error(`${f.name} is not an audio, Guitar Pro or MusicXML file Tab-y can read.`);
        }
        if (!file.tracks.length) throw new Error(`${f.name} has no guitar or bass track.`);
        if (file.tracks.length === 1) await importTracks(file, [file.tracks[0]!.index]);
        else {
          setPicked([]);
          setChoose(file);
        }
      } catch (e) {
        toast({ text: message(e), bad: true });
      }
    }
  };

  const blank = async () => {
    const rec = await library.create({
      score: createSong({ title: 'New tab', barCount: 8 }),
      recordingSync: [],
      videoSync: [],
    });
    open(rec.id);
  };

  const remove = async (t: TabRecord) => {
    await library.remove(t.id);
    toast({
      text: `Deleted ${t.title}.`,
      action: { label: 'Undo', run: () => void library.restore(t.id) },
    });
  };

  return (
    <div
      className={over ? 'library over' : 'library'}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void take([...e.dataTransfer.files]);
      }}
    >
      <header className="mast">
        <img src="./icon.svg" alt="" width="72" height="72" />
        <div>
          <h1>Tab-y</h1>
          <p>Drop in a recording and get a guitar tab you can play along with, fix and keep.</p>
        </div>
        <div className="mast-actions">
          <button type="button" className="primary" onClick={() => picker.current?.click()}>
            Add songs or tabs
          </button>
          <button type="button" onClick={() => void blank()}>
            Start a blank tab
          </button>
          <input
            ref={picker}
            type="file"
            hidden
            multiple
            accept={ACCEPT}
            aria-label="Add songs or tabs"
            onChange={(e) => {
              void take([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </div>
      </header>

      <main>
        {tabs && tabs.length > 0 && (
          <div className="filters">
            <input
              type="search"
              placeholder="Find a song or artist"
              aria-label="Find a song or artist"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <label>
              Sort by
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="updatedAt">Last changed</option>
                <option value="title">Title</option>
                <option value="artist">Artist</option>
              </select>
            </label>
          </div>
        )}
        {tabs?.length === 0 && (
          <div className="empty">
            <h2>Your library is empty</h2>
            <p>
              Drop files anywhere on this page. Tab-y reads MP3, M4A, WAV, FLAC and OGG recordings,
              and Guitar Pro or MusicXML tabs.
            </p>
            <p>Your music stays on this computer. Nothing is uploaded.</p>
          </div>
        )}
        {tabs && tabs.length > 0 && shown.length === 0 && (
          <p className="none">Nothing matches “{query}”.</p>
        )}
        <ul className="songs">
          {shown.map((t) => (
            <li key={t.id}>
              <a href={`#/tab/${t.id}`}>
                <span className="song-name">
                  <strong>{t.title}</strong>
                  <span>
                    {t.artist && `${t.artist}, `}
                    {tuningLabel(t.doc.score.parts[0]!.tuning)}
                    {t.doc.score.parts[0]!.capo > 0 && `, capo ${t.doc.score.parts[0]!.capo}`}
                    {t.doc.score.parts.length > 1 && ', two guitars'}
                  </span>
                </span>
                <TabStrip song={t.doc.score} />
              </a>
              <div className="song-actions">
                <button type="button" onClick={() => void library.duplicate(t.id)}>
                  Copy
                </button>
                <button
                  type="button"
                  onClick={() => void remove(t)}
                  aria-label={`Delete ${t.title}`}
                >
                  Delete
                </button>
              </div>
            </li>
          ))}
        </ul>
        {tabs && tabs.length > 0 && (
          <footer className="backup">
            <p>
              Tabs are saved in this browser only. Clearing its data removes them, so keep a backup.
              Add the backup file here to restore it.
            </p>
            <label>
              <input
                type="checkbox"
                checked={backupAudio}
                onChange={(e) => setBackupAudio(e.target.checked)}
              />
              Include recordings
            </label>
            <button
              type="button"
              onClick={() =>
                void library
                  .exportBackup(null, backupAudio)
                  .then((b) =>
                    download(b, `Tab-y backup ${new Date().toISOString().slice(0, 10)}.json`),
                  )
              }
            >
              Back up library
            </button>
          </footer>
        )}
      </main>

      {audio.length > 0 && (
        <TranscribeDialog
          files={audio}
          onClose={() => setAudio([])}
          onDone={(ids) => {
            setAudio([]);
            if (ids.length === 1) open(ids[0]!);
          }}
        />
      )}
      {choose && (
        <dialog
          className="modal"
          aria-label="Choose a track"
          ref={(d) => {
            if (d && !d.open) d.showModal();
          }}
          onClose={() => setChoose(null)}
        >
          <div className="modal-body">
            <h2>Which guitars do you want?</h2>
            <p>{choose.title} has more than one stringed part. Pick one or two.</p>
            <ul className="pick">
              {choose.tracks.map((t) => (
                <li key={t.index}>
                  <label>
                    <input
                      type="checkbox"
                      checked={picked.includes(t.index)}
                      disabled={picked.length === MAX_PARTS && !picked.includes(t.index)}
                      onChange={(e) =>
                        setPicked(
                          e.target.checked
                            ? [...picked, t.index].sort((x, y) => x - y)
                            : picked.filter((x) => x !== t.index),
                        )
                      }
                    />
                    <span>
                      <strong>{t.name}</strong> {t.strings} strings, {t.notes} notes
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="primary"
              disabled={!picked.length}
              onClick={() =>
                void importTracks(choose, picked).catch((e: unknown) =>
                  toast({ text: message(e), bad: true }),
                )
              }
            >
              Add to library
            </button>
            <button type="button" onClick={() => setChoose(null)}>
              Cancel
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}
