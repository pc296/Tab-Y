import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { toAscii } from '../domain/ascii';
import type { Bar, Position, TabScore } from '../domain/score';
import { barCount, hasHumanNotes, partScore, type Song, type SongPosition } from '../domain/song';
import { shiftSyncBars } from '../domain/sync';
import * as ed from '../editor/commands';
import * as sed from '../editor/song-commands';
import { library } from '../library/db';
import type { Doc, HearingRecord, TabRecord } from '../library/types';
import { RecordingMedia, YouTubeMedia, type Media } from '../player/media';
import { TabPlayer, type Box, type SourceKind } from '../player/tab-player';
import { toGuitarPro } from '../player/to-alphatab';
import { decodeAudio, transcribe } from '../transcribe/client';
import { stereoWidthDb } from '../transcribe/focus';
import { replaceSide } from '../transcribe/hear';
import { layoutDraft } from '../transcribe/layout';
import type { DraftSettings, Hearing } from '../transcribe/types';
import { DetailsPanel } from './DetailsPanel';
import { EditPanel } from './EditPanel';
import { GuitarsPanel, type Busy, type GuitarView } from './GuitarsPanel';
import { historyReducer, startHistory } from './history';
import { handleKey, type KeyActions } from './keys';
import { RhythmPanel } from './RhythmPanel';
import { SyncPanel } from './SyncPanel';
import { useToast } from './toast';
import { Transport } from './Transport';
import { download, message, safeName } from './util';

/** Notes the model scored below this are colored for review. */
const UNSURE_BELOW = 0.4;
/** Narrower than this, both sides carry the same sound and cannot be split. */
const MONO_DB = -25;

export function TabPage({ id }: { id: string }) {
  const [data, setData] = useState<{
    tab: TabRecord;
    audio: Blob | null;
    heard: HearingRecord | null;
  }>();
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      const tab = await library.tabs.get(id);
      if (!live) return;
      if (!tab || tab.deletedAt) return setMissing(true);
      const audio = tab.audioId ? ((await library.audio.get(tab.audioId))?.blob ?? null) : null;
      const heard = (await library.hearings.get(id)) ?? null;
      if (live) setData({ tab, audio, heard });
    })().catch((e: unknown) => {
      console.error(e);
      setMissing(true);
    });
    return () => {
      live = false;
    };
  }, [id]);

  if (missing)
    return (
      <main className="crash">
        <h1>This tab is not in your library</h1>
        <p>It may have been deleted, or saved in a different browser.</p>
        <a className="button primary" href="#/">
          Go to the library
        </a>
      </main>
    );
  if (!data) return <main className="crash" aria-busy="true" />;
  return <Workspace {...data} />;
}

type PanelName = 'edit' | 'rhythm' | 'guitars' | 'sync' | 'details';
const PANELS: [PanelName, string][] = [
  ['edit', 'Edit'],
  ['rhythm', 'Rhythm'],
  ['guitars', 'Guitars'],
  ['sync', 'Sync'],
  ['details', 'Details'],
];

function Workspace(props: { tab: TabRecord; audio: Blob | null; heard: HearingRecord | null }) {
  const { tab } = props;
  const [heard, setHeard] = useState(props.heard);
  const [history, dispatch] = useReducer(historyReducer, tab.doc, startHistory);
  const doc = history.present;
  const song = doc.score;
  const [audio, setAudio] = useState(props.audio);
  const [videoId, setVideoId] = useState(tab.videoId ?? null);
  const [videoReady, setVideoReady] = useState(false);
  const [cursor, setCursor] = useState<SongPosition>({ part: 0, bar: 0, beat: 0, string: 1 });
  const score = useMemo(() => partScore(song, cursor.part), [song, cursor.part]);
  const [view, setView] = useState<GuitarView>('both');
  const [muted, setMuted] = useState([false, false]);
  const [busy, setBusy] = useState<Busy | null>(null);
  const job = useRef<AbortController | null>(null);
  const shown = useMemo(
    () => (view === 'both' ? song.parts.map((_, i) => i) : [Math.min(view, song.parts.length - 1)]),
    [view, song.parts],
  );
  const [box, setBox] = useState<Box | null>(null);
  const [panel, setPanel] = useState<PanelName>(heard ? 'rhythm' : 'edit');
  const [source, setSource] = useState<SourceKind>('tab');
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState({ ms: 0, end: 0, bar: 0 });
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const [notation, setNotation] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [saved, setSaved] = useState<'saved' | 'saving' | 'failed'>('saved');
  const [clip, setClip] = useState<Bar | null>(null);
  const toast = useToast();

  const host = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const videoHost = useRef<HTMLDivElement>(null);
  const player = useRef<TabPlayer | null>(null);
  const media = useRef<Media | null>(null);
  const drawn = useRef<Song | null>(null);
  const latest = useRef({ doc, cursor, source, shown });
  latest.current = { doc, cursor, source, shown };

  const placeCursor = useCallback(() => {
    setBox(player.current?.boxOf(latest.current.cursor) ?? null);
  }, []);

  // One player for the life of the page.
  useEffect(() => {
    const p = new TabPlayer(
      host.current!,
      scroller.current!,
      {
        onReady: () => setReady(true),
        onPlaying: setPlaying,
        onPosition: (ms, end, bar) => setPos({ ms, end, bar }),
        onPick: setCursor,
        onRange: setRange,
        onError: (text) => toast({ text, bad: true }),
        onRendered: placeCursor,
      },
      { notation: false, zoom: 1, unsureBelow: UNSURE_BELOW, parts: latest.current.shown },
    );
    player.current = p;
    drawn.current = null;
    return () => {
      p.destroy();
      player.current = null;
      setReady(false);
    };
  }, [placeCursor, toast]);

  // Draw, starting from the first bar that changed.
  useEffect(() => {
    const { doc: d, source: s } = latest.current;
    const sync = s === 'video' ? d.videoSync : d.recordingSync;
    player.current!.setScore(song, sync, firstChange(drawn.current, song));
    drawn.current = song;
  }, [song]);

  useEffect(() => {
    player.current?.setMuted(song.parts.length > 1 ? muted : []);
  }, [muted, song.parts.length]);

  useEffect(() => {
    if (source !== 'tab')
      player.current!.setSync(source === 'video' ? doc.videoSync : doc.recordingSync);
  }, [doc.videoSync, doc.recordingSync, source]);

  const shownView = useRef('');
  useEffect(() => {
    const key = `${notation} ${zoom} ${shown.join()}`;
    if (shownView.current && shownView.current !== key)
      player.current!.setView({ notation, zoom, unsureBelow: UNSURE_BELOW, parts: shown });
    shownView.current = key;
  }, [notation, zoom, shown]);

  // Keep the cursor on a guitar that is on screen.
  useEffect(() => {
    setCursor((c) =>
      shown.includes(c.part) ? c : sed.sameMoment(latest.current.doc.score, c, shown[0]!),
    );
  }, [shown]);

  // Before the screen updates, so the box never trails the cursor by a step.
  useLayoutEffect(() => {
    placeCursor();
    player.current?.scrollTo(cursor);
  }, [cursor, placeCursor]);

  // Switch what you hear.
  useEffect(() => {
    const p = player.current;
    if (!p || source === 'tab') return;
    let m: Media | null = null;
    if (source === 'recording' && audio) m = new RecordingMedia(audio);
    if (source === 'video' && videoId && videoHost.current) {
      setVideoReady(false);
      m = new YouTubeMedia(videoHost.current, videoId, () => setVideoReady(true));
    }
    if (!m) return;
    media.current = m;
    const d = latest.current.doc;
    p.setSource(source, m, source === 'video' ? d.videoSync : d.recordingSync);
    p.setTabVolume(0);
    return () => {
      if (player.current === p) {
        p.setSource('tab', null, []);
        p.setTabVolume(1);
      }
      m.destroy();
      if (media.current === m) media.current = null;
    };
  }, [source, audio, videoId]);

  // Save a moment after the last change, and at once when leaving.
  const unsaved = useRef<Doc | null>(null);
  const snapped = useRef(false);
  const flush = useCallback(async () => {
    const d = unsaved.current;
    if (!d) return;
    unsaved.current = null;
    try {
      if (!snapped.current) {
        snapped.current = true;
        await library.snapshot(tab.id, tab.doc);
      }
      await library.saveDoc(tab.id, d);
      setSaved(unsaved.current ? 'saving' : 'saved');
    } catch (e) {
      console.error(e);
      unsaved.current ??= d;
      setSaved('failed');
      toast({
        text: 'This change was not saved. The browser may be out of storage. Export the tab to keep it.',
        bad: true,
      });
    }
  }, [tab, toast]);
  const lastDoc = useRef(doc);
  useEffect(() => {
    if (doc === lastDoc.current) return;
    lastDoc.current = doc;
    unsaved.current = doc;
    setSaved('saving');
    const t = window.setTimeout(() => void flush(), 600);
    return () => window.clearTimeout(t);
  }, [doc, flush]);
  useEffect(() => {
    const leave = () => void flush();
    document.addEventListener('visibilitychange', leave);
    window.addEventListener('pagehide', leave);
    return () => {
      document.removeEventListener('visibilitychange', leave);
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [flush]);

  const commit = useCallback(
    (change: Partial<Doc>, tag?: string) =>
      dispatch({
        type: 'commit',
        doc: { ...latest.current.doc, ...change },
        ...(tag ? { tag } : {}),
      }),
    [],
  );

  const applySong = useCallback(
    (r: sed.SongEdit, extra: Partial<Doc> = {}): boolean => {
      if (!r.ok) {
        toast({ text: r.reason });
        return false;
      }
      commit({ score: r.song, ...extra });
      setCursor((c) => clampCursor(r.song, r.at ?? c));
      if (r.notice) toast({ text: r.notice });
      return true;
    },
    [commit, toast],
  );
  /** Applies an edit to the guitar the cursor is on. */
  const apply = useCallback(
    (r: ed.EditResult, extra: Partial<Doc> = {}): boolean => {
      const { doc: d, cursor: c } = latest.current;
      return applySong(sed.inPart(d.score, c.part, r), extra);
    },
    [applySong],
  );

  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  useEffect(() => setCursor((c) => clampCursor(song, c)), [song]);

  const bars = useCallback(
    (r: sed.SongEdit, at: number, delta: 1 | -1) => {
      const d = latest.current.doc;
      applySong(r, {
        recordingSync: shiftSyncBars(d.recordingSync, at, delta),
        videoSync: shiftSyncBars(d.videoSync, at, delta),
      });
    },
    [applySong],
  );

  const redraft = useCallback(
    (change: Partial<DraftSettings>, fresh?: Hearing) => {
      const d = latest.current.doc;
      const hearing = fresh ?? heard?.hearing;
      if (!hearing || !d.draft) return;
      const draft = { ...d.draft, ...change };
      const edited = hasHumanNotes(d.score);
      const out = layoutDraft(hearing, draft, {
        title: d.score.title,
        artist: d.score.artist,
        names: d.score.parts.map((p) => p.name),
      });
      commit(
        { score: out.song, recordingSync: out.sync, draft },
        fresh || change.parts ? undefined : 'draft',
      );
      if (edited)
        toast({
          text: 'The tab was laid out again, which replaced your edits.',
          action: { label: 'Undo', run: undo },
        });
    },
    [commit, heard, toast, undo],
  );

  /** Listens to a recording again, then lays out both guitars. */
  const listenAgain = async (blob: Blob, onto: number | null) => {
    if (!heard || !doc.draft) return;
    const ctl = new AbortController();
    job.current = ctl;
    player.current?.pause();
    try {
      setBusy({ text: 'Reading the recording', fraction: 0 });
      const channels = await decodeAudio(blob);
      if (
        onto === null &&
        (channels.length < 2 || stereoWidthDb(channels[0]!, channels[1]!) < MONO_DB)
      ) {
        toast({
          text: 'Both sides of this recording sound the same, so the guitars cannot be split automatically. Add an empty guitar and move notes across, or use a separate file.',
        });
        return;
      }
      const hearing = await transcribe(
        channels,
        onto === null ? 'split' : 'mix',
        (fraction) => setBusy({ text: 'Listening for each guitar', fraction }),
        ctl.signal,
      );
      const st = latest.current.doc.draft!;
      const parts = [st.parts[0]!, st.parts[1] ?? st.parts[0]!];
      const left = (onto === 0) !== st.swap;
      const next =
        onto === null
          ? hearing
          : replaceSide(heard.hearing, hearing.notes, left ? 'left' : 'right');
      const rec = { ...heard, hearing: next };
      await library.saveHearing(rec);
      setHeard(rec);
      redraft({ parts }, next);
    } catch (e) {
      if (!ctl.signal.aborted) toast({ text: message(e), bad: true });
    } finally {
      setBusy(null);
    }
  };
  useEffect(() => () => job.current?.abort(), []);

  const actions = useMemo((): KeyActions => {
    const now = () => latest.current;
    const move = (dir: 1 | -1) => {
      const { doc: d, cursor: c } = now();
      const to = ed.stepBeat(partScore(d.score, c.part), c, dir);
      if (to) setCursor({ ...to, part: c.part });
    };
    const run = (f: (s: TabScore, c: Position) => ed.EditResult) => () => {
      const { doc: d, cursor: c } = now();
      apply(f(partScore(d.score, c.part), c));
    };
    const unsure = (dir: 1 | -1) => {
      const { doc: d, cursor: c } = now();
      const to = sed.nextUnsureIn(d.score, c, UNSURE_BELOW, now().shown, dir);
      if (to) setCursor(to);
      else toast({ text: 'There are no unsure notes left.' });
    };
    return {
      playPause: () => player.current?.playPause(),
      left: () => move(-1),
      right: () => move(1),
      up: () => {
        const { doc: d, cursor: c } = now();
        if (c.string > 1) return setCursor({ ...c, string: c.string - 1 });
        // Off the top of one guitar is the bottom of the one above.
        if (c.part === 0 || !now().shown.includes(c.part - 1)) return;
        const to = sed.sameMoment(d.score, c, c.part - 1);
        setCursor({ ...to, string: d.score.parts[to.part]!.tuning.length });
      },
      down: () => {
        const { doc: d, cursor: c } = now();
        if (c.string < d.score.parts[c.part]!.tuning.length)
          return setCursor({ ...c, string: c.string + 1 });
        if (!now().shown.includes(c.part + 1)) return;
        setCursor({ ...sed.sameMoment(d.score, c, c.part + 1), string: 1 });
      },
      firstBeat: () => setCursor((c) => ({ ...c, beat: 0 })),
      fret: (n) => {
        const { doc: d, cursor: c } = now();
        const r = sed.inPart(d.score, c.part, ed.setFret(partScore(d.score, c.part), c, n));
        if (r.ok) commit({ score: r.song }, `fret-${c.part}-${c.bar}-${c.beat}-${c.string}`);
        else toast({ text: r.reason });
      },
      remove: run(ed.deleteNote),
      clearBeat: run(ed.clearBeat),
      duration: (change) => {
        const { doc: d, cursor: c } = now();
        const part = partScore(d.score, c.part);
        const b = part.bars[c.bar]?.beats[c.beat];
        if (!b) return;
        const next = change({
          value: b.value,
          dots: b.dots,
          ...(b.tuplet ? { tuplet: b.tuplet } : {}),
        });
        if (next) apply(ed.setDuration(part, c, next));
      },
      split: run(ed.splitBeat),
      toString: (dir) => run((s, c) => ed.moveToString(s, c, dir))(),
      inTime: (dir) => run((s, c) => ed.moveInTime(s, c, dir))(),
      tie: run(ed.toggleTie),
      technique: (t) => run((s, c) => ed.toggleTechnique(s, c, t))(),
      insertBar: () => {
        const { doc: d, cursor: c } = now();
        bars(sed.insertBarAll(d.score, c.part, c.bar + 1), c.bar + 1, 1);
      },
      deleteBar: () => {
        const { doc: d, cursor: c } = now();
        bars(sed.deleteBarAll(d.score, c.part, c.bar), c.bar, -1);
      },
      copyBar: () => {
        const { doc: d, cursor: c } = now();
        setClip(structuredClone(d.score.parts[c.part]!.bars[c.bar]!));
        toast({ text: `Copied bar ${c.bar + 1}.` });
      },
      pasteBar: () => {
        if (!clip) return toast({ text: 'Copy a bar first.' });
        run((s, c) => ed.replaceBar(s, c.bar, clip))();
      },
      confirm: () => {
        const { doc: d, cursor: c } = now();
        const r = sed.inPart(d.score, c.part, ed.confirmBeat(partScore(d.score, c.part), c));
        if (!r.ok) return;
        commit({ score: r.song });
        const to = sed.nextUnsureIn(r.song, c, UNSURE_BELOW, now().shown);
        if (to) setCursor(to);
        else toast({ text: 'That was the last unsure note.' });
      },
      nextUnsure: () => unsure(1),
      prevUnsure: () => unsure(-1),
      otherGuitar: (wholeBeat) => {
        const { doc: d, cursor: c } = now();
        applySong(sed.moveNotes(d.score, c.part, wholeBeat ? sed.beatPicks(d.score, c) : [c]));
      },
      hear: () => player.current?.playBeat(now().cursor),
      undo,
      redo,
    };
  }, [apply, applySong, bars, clip, commit, redo, toast, undo]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => handleKey(e, actions, latest.current);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [actions]);

  const unsureCount = useMemo(
    () =>
      shown
        .flatMap((i) => song.parts[i]?.bars ?? [])
        .flatMap((b) => b.beats)
        .reduce((m, x) => m + x.notes.filter((n) => ed.isUnsure(n, UNSURE_BELOW)).length, 0),
    [song, shown],
  );

  const exportAs = (kind: string) => {
    const name = safeName(song.title);
    try {
      if (kind === 'gp') download(new Blob([toGuitarPro(song) as BlobPart]), `${name}.gp`);
      if (kind === 'txt')
        download(new Blob([toAscii(song)], { type: 'text/plain' }), `${name}.txt`);
      if (kind === 'print') player.current?.print();
      if (kind === 'json')
        void flush()
          .then(() => library.exportBackup([tab.id], false))
          .then((b) => download(b, `${name}.json`));
    } catch (e) {
      toast({ text: message(e), bad: true });
    }
  };

  const chooseSource = (s: SourceKind) => {
    if ((s === 'recording' && !audio) || (s === 'video' && !videoId)) {
      setPanel('sync');
      toast({ text: s === 'video' ? 'Add a YouTube link first.' : 'Add a recording first.' });
      return;
    }
    setSource(s);
    if (s === 'video') setPanel('sync');
  };

  return (
    <div className="workspace">
      <header className="bar">
        <a href="#/" className="home">
          <img src="./icon.svg" alt="" width="34" height="34" />
          Library
        </a>
        <h1>
          {song.title}
          {song.artist && <span> {song.artist}</span>}
        </h1>
        <span className={`save ${saved}`} role="status">
          {{ saved: 'Saved', saving: 'Saving', failed: 'Not saved' }[saved]}
        </span>
        <div className="row">
          <button
            type="button"
            onClick={undo}
            disabled={!history.past.length}
            title="Undo (Ctrl+Z)"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={redo}
            disabled={!history.future.length}
            title="Redo (Ctrl+Y)"
          >
            Redo
          </button>
          <select
            aria-label="Export or print"
            value=""
            onChange={(e) => {
              exportAs(e.target.value);
              e.target.blur();
            }}
          >
            <option value="" disabled>
              Export
            </option>
            <option value="gp">Guitar Pro file</option>
            <option value="txt">Text tab</option>
            <option value="json">Tab-y file</option>
            <option value="print">Print or save as PDF</option>
          </select>
        </div>
      </header>

      <div className="sheet" ref={scroller}>
        <div className="page">
          <div className="host" ref={host} />
          {box && (
            <div
              className="cursor"
              data-testid="cursor"
              style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
            />
          )}
        </div>
      </div>

      <aside className="side" aria-label="Tools">
        <div className="tabs" role="tablist">
          {PANELS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={panel === key}
              onClick={() => setPanel(key)}
            >
              {label}
            </button>
          ))}
        </div>
        {source === 'video' && videoId && (
          <div className="video">
            <div ref={videoHost} />
          </div>
        )}
        <div className="panel" role="tabpanel">
          {panel === 'edit' && (
            <EditPanel
              score={score}
              guitar={song.parts.length > 1 ? song.parts[cursor.part]!.name : null}
              cursor={cursor}
              actions={actions}
              unsure={unsureCount}
            />
          )}
          {panel === 'rhythm' && (
            <RhythmPanel
              doc={doc}
              heard={heard}
              bar={cursor.bar}
              onRedraft={redraft}
              onTempo={(tempoBpm) => commit({ score: { ...song, tempoBpm } }, 'tempo')}
              onTimeSig={(sig) => applySong(sed.setTimeSignatureAll(song, cursor.bar, sig))}
            />
          )}
          {panel === 'guitars' && (
            <GuitarsPanel
              doc={doc}
              heard={heard}
              hasAudio={!!audio}
              bar={cursor.bar}
              view={view}
              muted={muted}
              busy={busy}
              onView={setView}
              onMuted={setMuted}
              onAdd={() => {
                const st = doc.draft;
                if (
                  applySong(
                    sed.addPart(song),
                    st ? { draft: { ...st, parts: [st.parts[0]!, st.parts[0]!] } } : {},
                  )
                )
                  setView('both');
              }}
              onSplit={() => audio && void listenAgain(audio, null)}
              onFill={(part, f) => void listenAgain(f, part)}
              onCancel={() => job.current?.abort()}
              onCenter={(center) => redraft({ center })}
              onSwap={() => {
                const st = doc.draft;
                applySong(
                  sed.swapParts(song),
                  st ? { draft: { ...st, swap: !st.swap, parts: [...st.parts].reverse() } } : {},
                );
              }}
              onCombine={() => {
                setView('both');
                redraft({ parts: [doc.draft!.parts[0]!] });
              }}
              onDelete={(part) => {
                const { name } = song.parts[part]!;
                setView('both');
                // The remaining part no longer matches what was heard, so stop offering to redo it.
                if (applySong(sed.removePart(song, part), { draft: undefined }))
                  toast({ text: `Deleted ${name}.`, action: { label: 'Undo', run: undo } });
              }}
              onRename={(part, name) =>
                commit(
                  {
                    score: {
                      ...song,
                      parts: song.parts.map((p, i) => (i === part ? { ...p, name } : p)),
                    },
                  },
                  `name-${part}`,
                )
              }
              onRefinger={(part) => {
                const p = partScore(song, part);
                applySong(sed.inPart(song, part, ed.retune(p, p.tuning, p.capo, 'keepPitch')));
              }}
              onMoveBars={(part, from, to) =>
                applySong(sed.moveNotes(song, part, sed.barPicks(song, part, from, to)))
              }
            />
          )}
          {panel === 'sync' && (
            <SyncPanel
              doc={doc}
              source={source}
              hasAudio={!!audio}
              videoId={videoId}
              videoReady={videoReady}
              now={() => media.current?.timeMs ?? 0}
              onSource={chooseSource}
              onSync={(points, tag) =>
                commit(source === 'video' ? { videoSync: points } : { recordingSync: points }, tag)
              }
              onGoTo={(bar) => player.current?.goToBar(bar)}
              onVideo={(v) => {
                setVideoId(v);
                setSource(v ? 'video' : 'tab');
                void library.tabs
                  .where('id')
                  .equals(tab.id)
                  .modify((t) => {
                    if (v) t.videoId = v;
                    else delete t.videoId;
                  });
              }}
              onAudio={(f) => {
                void library
                  .attachAudio(tab.id, { name: f.name, blob: f })
                  .then(() => {
                    setAudio(f);
                    setSource('recording');
                  })
                  .catch((e: unknown) => toast({ text: message(e), bad: true }));
              }}
            />
          )}
          {panel === 'details' && (
            <DetailsPanel
              key={`${cursor.part} ${score.tuning.join()} ${score.capo}`}
              song={song}
              part={cursor.part}
              heard={heard}
              tabId={tab.id}
              onMeta={(m) => commit({ score: { ...song, ...m } }, 'meta')}
              onRetune={(tuning, capo, mode) => {
                const r = ed.retune(score, tuning, capo, mode);
                const st = doc.draft;
                const draft = st
                  ? {
                      draft: {
                        ...st,
                        parts: st.parts.map((p, i) => (i === cursor.part ? { tuning, capo } : p)),
                      },
                    }
                  : {};
                if (apply(r, draft) && r.dropped)
                  toast({
                    text:
                      r.dropped === 1
                        ? '1 note does not fit this tuning and was removed.'
                        : `${r.dropped} notes do not fit this tuning and were removed.`,
                    action: { label: 'Undo', run: undo },
                  });
              }}
              onRestore={(d) => commit(d)}
            />
          )}
        </div>
      </aside>

      <Transport
        ready={ready}
        playing={playing}
        pos={pos}
        source={source}
        hasAudio={!!audio}
        hasVideo={!!videoId}
        barCount={barCount(song)}
        range={range}
        notation={notation}
        zoom={zoom}
        player={player}
        onSource={chooseSource}
        onNotation={setNotation}
        onZoom={setZoom}
      />
    </div>
  );
}

function clampCursor(s: Song, c: SongPosition): SongPosition {
  const part = Math.min(c.part, s.parts.length - 1);
  const p = s.parts[part]!;
  const bar = Math.min(c.bar, p.bars.length - 1);
  const beat = Math.min(c.beat, p.bars[bar]!.beats.length - 1);
  const string = Math.min(c.string, p.tuning.length);
  const same = part === c.part && bar === c.bar && beat === c.beat && string === c.string;
  return same ? c : { part, bar, beat, string };
}

/** First bar that differs, or undefined when the whole sheet must be drawn again. */
function firstChange(a: Song | null, b: Song): number | undefined {
  if (!a) return undefined;
  const frame = (s: Song) =>
    JSON.stringify([
      s.title,
      s.artist,
      s.tempoBpm,
      s.parts.map((p) => [p.name, p.tuning, p.capo, p.bars.length]),
    ]);
  if (frame(a) !== frame(b)) return undefined;
  const i = a.parts[0]!.bars.findIndex((_, k) =>
    a.parts.some((p, n) => JSON.stringify(p.bars[k]) !== JSON.stringify(b.parts[n]!.bars[k])),
  );
  return i <= 0 ? undefined : i - 1;
}
