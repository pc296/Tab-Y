import { useEffect, useRef, useState } from 'react';
import { putSync, shiftSync, tidySync, type SyncPoint } from '../domain/sync';
import type { Doc } from '../library/types';
import { parseVideoId } from '../player/media';
import type { SourceKind } from '../player/tab-player';
import { clock } from './util';

export function SyncPanel(props: {
  doc: Doc;
  source: SourceKind;
  hasAudio: boolean;
  videoId: string | null;
  videoReady: boolean;
  now: () => number;
  onSource: (s: SourceKind) => void;
  onSync: (points: SyncPoint[], tag?: string) => void;
  onGoTo: (bar: number) => void;
  onVideo: (id: string | null) => void;
  onAudio: (f: File) => void;
}) {
  const { doc, source, onSync } = props;
  const [link, setLink] = useState('');
  const [bad, setBad] = useState(false);
  const [next, setNext] = useState(0);
  const points = source === 'video' ? doc.videoSync : doc.recordingSync;
  const barCount = doc.score.parts[0]!.bars.length;
  const video = source === 'video';

  const mark = () => {
    onSync(putSync(points, { bar: next, timeMs: props.now() }), 'mark');
    setNext(Math.min(barCount - 1, next + 1));
  };
  const markRef = useRef(mark);
  useEffect(() => {
    markRef.current = mark;
  });
  useEffect(() => {
    if (source === 'tab') return;
    const on = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'm' || e.repeat || e.ctrlKey || e.metaKey) return;
      if ((e.target as HTMLElement).closest('input:not([type=range]), select, textarea')) return;
      e.preventDefault();
      markRef.current();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [source]);

  return (
    <>
      <section>
        <h2>YouTube video</h2>
        {props.videoId ? (
          <div className="row">
            <button
              type="button"
              aria-pressed={video}
              onClick={() => props.onSource(video ? 'tab' : 'video')}
            >
              {video ? 'Stop using the video' : 'Play with the video'}
            </button>
            <button type="button" onClick={() => props.onVideo(null)}>
              Remove link
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const id = parseVideoId(link);
              setBad(!id);
              if (id) {
                props.onVideo(id);
                setLink('');
              }
            }}
          >
            <label className="field">
              Video link
              <input
                type="text"
                inputMode="url"
                placeholder="https://www.youtube.com/watch?v=…"
                value={link}
                aria-invalid={bad}
                onChange={(e) => setLink(e.target.value)}
              />
            </label>
            {bad && (
              <p className="error" role="alert">
                That is not a YouTube video link. Copy it from the address bar or the Share button.
              </p>
            )}
            <button type="submit">Add video</button>
            <p className="hint">
              The video plays from YouTube. Tab-y does not copy or listen to it.
            </p>
          </form>
        )}
      </section>
      <section>
        <h2>Recording</h2>
        <div className="row">
          {props.hasAudio && (
            <button
              type="button"
              aria-pressed={source === 'recording'}
              onClick={() => props.onSource(source === 'recording' ? 'tab' : 'recording')}
            >
              {source === 'recording' ? 'Stop using the recording' : 'Play with the recording'}
            </button>
          )}
          <label className="button">
            {props.hasAudio ? 'Replace' : 'Add a recording'}
            <input
              type="file"
              className="hidden-input"
              accept="audio/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) props.onAudio(f);
              }}
            />
          </label>
        </div>
      </section>
      {source !== 'tab' && (
        <section>
          <h2>Line up the tab</h2>
          {video && !props.videoReady && <p>Waiting for the video.</p>}
          <p>
            Play it, then press the button (or M) each time a new bar starts. If the tempo is
            steady, mark the first bar and a few later ones.
          </p>
          <label className="field">
            Next bar to mark
            <input
              type="number"
              min={1}
              max={barCount}
              value={next + 1}
              onChange={(e) =>
                setNext(Math.min(barCount, Math.max(1, Number(e.target.value) || 1)) - 1)
              }
            />
          </label>
          <button
            type="button"
            className="tap"
            onPointerDown={mark}
            onKeyDown={(e) => {
              if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) mark();
            }}
          >
            Bar {next + 1} starts now
          </button>
          {video && doc.recordingSync.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => {
                  const from =
                    doc.recordingSync.find((p) => p.bar >= next) ?? doc.recordingSync[0]!;
                  onSync(tidySync(shiftSync(doc.recordingSync, props.now() - from.timeMs)));
                }}
              >
                Same performance as my recording
              </button>
              <p className="hint">
                Pause the video right where bar {next + 1} starts, then press this. Every bar lines
                up at once.
              </p>
            </>
          )}
          <div className="row">
            <button
              type="button"
              disabled={!points.length}
              onClick={() => onSync(shiftSync(points, -25), 'nudge')}
            >
              Cursor earlier
            </button>
            <button
              type="button"
              disabled={!points.length}
              onClick={() => onSync(shiftSync(points, 25), 'nudge')}
            >
              Cursor later
            </button>
            <button type="button" disabled={!points.length} onClick={() => onSync([])}>
              Clear marks
            </button>
          </div>
          <details>
            <summary>
              {points.length} {points.length === 1 ? 'mark' : 'marks'}
            </summary>
            <ol className="marks">
              {points.map((p) => (
                <li key={p.bar}>
                  <button type="button" onClick={() => props.onGoTo(p.bar)}>
                    Bar {p.bar + 1}
                  </button>
                  <span>{clock(p.timeMs)}</span>
                  <button
                    type="button"
                    aria-label={`Remove the mark on bar ${p.bar + 1}`}
                    onClick={() => onSync(points.filter((q) => q.bar !== p.bar))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ol>
          </details>
        </section>
      )}
    </>
  );
}
