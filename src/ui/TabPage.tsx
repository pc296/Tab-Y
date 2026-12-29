import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { toAscii } from '../domain/ascii';
import type { Bar, Position, TabScore } from '../domain/score';
import { shiftSyncBars } from '../domain/sync';
import * as ed from '../editor/commands';
import { library } from '../library/db';
import type { Doc, HearingRecord, TabRecord } from '../library/types';
import { RecordingMedia, YouTubeMedia, type Media } from '../player/media';
import { TabPlayer, type Box, type SourceKind } from '../player/tab-player';
import { toGuitarPro } from '../player/to-alphatab';
import { layoutDraft } from '../transcribe/layout';
import type { DraftSettings } from '../transcribe/types';
import { DetailsPanel } from './DetailsPanel';
import { EditPanel } from './EditPanel';
import { historyReducer, startHistory } from './history';
import { handleKey, type KeyActions } from './keys';
import { RhythmPanel } from './RhythmPanel';
import { SyncPanel } from './SyncPanel';
import { useToast } from './toast';
import { Transport } from './Transport';
import { download, message, safeName } from './util';

/** Notes the model scored below this are colored for review. */
const UNSURE_BELOW = 0.4;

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

type PanelName = 'edit' | 'rhythm' | 'sync' | 'details';
const PANELS: [PanelName, string][] = [
  ['edit', 'Edit'],
  ['rhythm', 'Rhythm'],
  ['sync', 'Sync'],
  ['details', 'Details'],
];

function Workspace(props: { tab: TabRecord; audio: Blob | null; heard: HearingRecord | null }) {
  const { tab, heard } = props;
  const [history, dispatch] = useReducer(historyReducer, tab.doc, startHistory);
  const doc = history.present;
  const score = doc.score;
  const [audio, setAudio] = useState(props.audio);
  const [videoId, setVideoId] = useState(tab.videoId ?? null);
  const [videoReady, setVideoReady] = useState(false);
  const [cursor, setCursor] = useState<Position>({ bar: 0, beat: 0, string: 1 });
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
  const drawn = useRef<TabScore | null>(null);
  const latest = useRef({ doc, cursor, source });
  latest.current = { doc, cursor, source };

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
      { notation: false, zoom: 1, unsureBelow: UNSURE_BELOW },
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
    player.current!.setScore(score, sync, firstChange(drawn.current, score));
    drawn.current = score;
  }, [score]);

  useEffect(() => {
    if (source !== 'tab')
      player.current!.setSync(source === 'video' ? doc.videoSync : doc.recordingSync);
  }, [doc.videoSync, doc.recordingSync, source]);

  const shownView = useRef('');
  useEffect(() => {
    const key = `${notation} ${zoom}`;
    if (shownView.current && shownView.current !== key)
      player.current!.setView({ notation, zoom, unsureBelow: UNSURE_BELOW });
    shownView.current = key;
  }, [notation, zoom]);

  useEffect(() => {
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

  const apply = useCallback(
    (r: ed.EditResult, extra: Partial<Doc> = {}): boolean => {
      if (!r.ok) {
        toast({ text: r.reason });
        return false;
      }
      commit({ score: r.score, ...extra });
      setCursor((c) => clampCursor(r.score, r.at ?? c));
      return true;
    },
    [commit, toast],
  );

  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  useEffect(() => setCursor((c) => clampCursor(score, c)), [score]);

  const bars = useCallback(
    (r: ed.EditResult, at: number, delta: 1 | -1) => {
      const d = latest.current.doc;
      apply(r, {
        recordingSync: shiftSyncBars(d.recordingSync, at, delta),
        videoSync: shiftSyncBars(d.videoSync, at, delta),
      });
    },
    [apply],
  );

  const redraft = useCallback(
    (change: Partial<DraftSettings>) => {
      const d = latest.current.doc;
      if (!heard || !d.draft) return;
      const draft = { ...d.draft, ...change };
      const edited = d.score.bars.some((b) =>
        b.beats.some((x) => x.notes.some((n) => n.origin === 'human')),
      );
      const out = layoutDraft(heard.hearing, draft, {
        title: d.score.title,
        artist: d.score.artist,
      });
      commit({ score: out.score, recordingSync: out.sync, draft }, 'draft');
      if (edited)
        toast({
          text: 'The tab was laid out again, which replaced your edits.',
          action: { label: 'Undo', run: undo },
        });
    },
    [commit, heard, toast, undo],
  );

  const actions = useMemo((): KeyActions => {
    const now = () => latest.current;
    const move = (dir: 1 | -1) => {
      const { doc: d, cursor: c } = now();
      const to = ed.stepBeat(d.score, c, dir);
      if (to) setCursor(to);
    };
    const run = (f: (s: TabScore, c: Position) => ed.EditResult) => () => {
      const { doc: d, cursor: c } = now();
      apply(f(d.score, c));
    };
    const unsure = (dir: 1 | -1) => {
      const { doc: d, cursor: c } = now();
      const to = ed.nextUnsure(d.score, c, UNSURE_BELOW, dir);
      if (to) setCursor(to);
      else toast({ text: 'There are no unsure notes left.' });
    };
    return {
      playPause: () => player.current?.playPause(),
      left: () => move(-1),
      right: () => move(1),
      up: () => setCursor((c) => ({ ...c, string: Math.max(1, c.string - 1) })),
      down: () =>
        setCursor((c) => ({
          ...c,
          string: Math.min(now().doc.score.tuning.length, c.string + 1),
        })),
      firstBeat: () => setCursor((c) => ({ ...c, beat: 0 })),
      fret: (n) => {
        const { doc: d, cursor: c } = now();
        const r = ed.setFret(d.score, c, n);
        if (r.ok) commit({ score: r.score }, `fret-${c.bar}-${c.beat}-${c.string}`);
        else toast({ text: r.reason });
      },
      remove: run(ed.deleteNote),
      clearBeat: run(ed.clearBeat),
      duration: (change) => {
        const { doc: d, cursor: c } = now();
        const b = d.score.bars[c.bar]?.beats[c.beat];
        if (!b) return;
        const next = change({
          value: b.value,
          dots: b.dots,
          ...(b.tuplet ? { tuplet: b.tuplet } : {}),
        });
        if (next) apply(ed.setDuration(d.score, c, next));
      },
      split: run(ed.splitBeat),
      toString: (dir) => run((s, c) => ed.moveToString(s, c, dir))(),
      inTime: (dir) => run((s, c) => ed.moveInTime(s, c, dir))(),
      tie: run(ed.toggleTie),
      technique: (t) => run((s, c) => ed.toggleTechnique(s, c, t))(),
      insertBar: () => {
        const { doc: d, cursor: c } = now();
        bars(ed.insertBar(d.score, c.bar + 1), c.bar + 1, 1);
      },
      deleteBar: () => {
        const { doc: d, cursor: c } = now();
        bars(ed.deleteBar(d.score, c.bar), c.bar, -1);
      },
      copyBar: () => {
        const { doc: d, cursor: c } = now();
        setClip(structuredClone(d.score.bars[c.bar]!));
        toast({ text: `Copied bar ${c.bar + 1}.` });
      },
      pasteBar: () => {
        if (!clip) return toast({ text: 'Copy a bar first.' });
        run((s, c) => ed.replaceBar(s, c.bar, clip))();
      },
      confirm: () => {
        const { doc: d, cursor: c } = now();
        const r = ed.confirmBeat(d.score, c);
        if (!r.ok) return;
        commit({ score: r.score });
        const to = ed.nextUnsure(r.score, c, UNSURE_BELOW);
        if (to) setCursor(to);
        else toast({ text: 'That was the last unsure note.' });
      },
      nextUnsure: () => unsure(1),
      prevUnsure: () => unsure(-1),
      hear: () => player.current?.playBeat(now().cursor),
      undo,
      redo,
    };
  }, [apply, bars, clip, commit, redo, toast, undo]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => handleKey(e, actions, latest.current);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [actions]);

  const unsureCount = useMemo(
    () =>
      score.bars.reduce(
        (t, b) =>
          t +
          b.beats.reduce(
            (m, x) => m + x.notes.filter((n) => ed.isUnsure(n, UNSURE_BELOW)).length,
            0,
          ),
        0,
      ),
    [score],
  );

  const exportAs = (kind: string) => {
    const name = safeName(score.title);
    try {
      if (kind === 'gp') download(new Blob([toGuitarPro(score) as BlobPart]), `${name}.gp`);
      if (kind === 'txt')
        download(new Blob([toAscii(score)], { type: 'text/plain' }), `${name}.txt`);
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
          {score.title}
          {score.artist && <span> {score.artist}</span>}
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
            <EditPanel score={score} cursor={cursor} actions={actions} unsure={unsureCount} />
          )}
          {panel === 'rhythm' && (
            <RhythmPanel
              doc={doc}
              heard={heard}
              bar={cursor.bar}
              onRedraft={redraft}
              onTempo={(tempoBpm) => commit({ score: { ...score, tempoBpm } }, 'tempo')}
              onTimeSig={(sig) => apply(ed.setTimeSignature(score, cursor.bar, sig))}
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
              key={`${score.tuning.join()} ${score.capo}`}
              doc={doc}
              heard={heard}
              tabId={tab.id}
              onMeta={(m) => commit({ score: { ...score, ...m } }, 'meta')}
              onRetune={(tuning, capo, mode) => {
                const r = ed.retune(score, tuning, capo, mode);
                const draft = doc.draft ? { draft: { ...doc.draft, tuning, capo } } : {};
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
        barCount={score.bars.length}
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

function clampCursor(s: TabScore, c: Position): Position {
  const bar = Math.min(c.bar, s.bars.length - 1);
  const beat = Math.min(c.beat, s.bars[bar]!.beats.length - 1);
  const string = Math.min(c.string, s.tuning.length);
  return bar === c.bar && beat === c.beat && string === c.string ? c : { bar, beat, string };
}

/** First bar that differs, or undefined when the whole sheet must be drawn again. */
function firstChange(a: TabScore | null, b: TabScore): number | undefined {
  if (!a || a.bars.length !== b.bars.length) return undefined;
  if (
    a.title !== b.title ||
    a.artist !== b.artist ||
    a.capo !== b.capo ||
    a.tempoBpm !== b.tempoBpm ||
    a.tuning.join() !== b.tuning.join()
  )
    return undefined;
  const i = a.bars.findIndex((x, k) => JSON.stringify(x) !== JSON.stringify(b.bars[k]));
  return i <= 0 ? undefined : i - 1;
}
