import { useState } from 'react';
import type { Doc, HearingRecord } from '../library/types';
import { leanShare } from '../transcribe/stereo';
import type { CenterNotes } from '../transcribe/types';

export type GuitarView = 'both' | 0 | 1;

export interface Busy {
  text: string;
  fraction: number;
}

export function GuitarsPanel(props: {
  doc: Doc;
  heard: HearingRecord | null;
  hasAudio: boolean;
  bar: number;
  view: GuitarView;
  muted: boolean[];
  busy: Busy | null;
  onView: (v: GuitarView) => void;
  onMuted: (m: boolean[]) => void;
  onAdd: () => void;
  onSplit: () => void;
  onFill: (part: number, file: File) => void;
  onCancel: () => void;
  onCenter: (c: CenterNotes) => void;
  onSwap: () => void;
  onCombine: () => void;
  onDelete: (part: number) => void;
  onRename: (part: number, name: string) => void;
  onRefinger: (part: number) => void;
  onMoveBars: (part: number, from: number, to: number) => void;
}) {
  const { doc, heard, muted } = props;
  const parts = doc.score.parts;
  const bars = parts[0]!.bars.length;
  const [from, setFrom] = useState(props.bar);
  const [to, setTo] = useState(props.bar);
  const draft = doc.draft && heard ? doc.draft : null;
  const split = heard?.hearing.focus === 'split';

  if (props.busy)
    return (
      <section>
        <h2>{props.busy.text}</h2>
        <progress max={1} value={props.busy.fraction} aria-label="Progress" />
        <button type="button" onClick={props.onCancel}>
          Cancel
        </button>
      </section>
    );

  const file = (part: number, label: string) => (
    <label className="button">
      {label}
      <input
        type="file"
        className="hidden-input"
        accept="audio/*"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) props.onFill(part, f);
        }}
      />
    </label>
  );

  if (parts.length === 1)
    return (
      <>
        {draft && props.hasAudio && (
          <section>
            <h2>Split into two guitars</h2>
            <p>
              If the guitars sit on different sides of the recording, Tab-y can give each its own
              part. This listens again and lays the tab out from scratch.
            </p>
            <button type="button" className="primary" onClick={props.onSplit}>
              Split by left and right
            </button>
          </section>
        )}
        {draft && (
          <section>
            <h2>Use a separate recording</h2>
            <p>
              Have a file with only the second guitar? It has to start at the same moment as this
              one.
            </p>
            <div className="row">{file(1, 'Add Guitar 2 from a file')}</div>
          </section>
        )}
        <section>
          <h2>Write it yourself</h2>
          <p>Adds an empty second part. Your tab stays as it is on Guitar 1.</p>
          <button type="button" onClick={props.onAdd}>
            Add an empty guitar
          </button>
        </section>
      </>
    );

  const solo = (i: number) => !muted[i] && !!muted[1 - i];
  const bar = (v: string) => Math.min(bars, Math.max(1, Number(v) || 1)) - 1;
  const other = (i: number) => parts[1 - i]!.name;
  return (
    <>
      <section>
        <h2>Show</h2>
        <div className="grid3" role="group" aria-label="Guitars to show">
          {(['both', 0, 1] as GuitarView[]).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={props.view === v}
              onClick={() => props.onView(v)}
            >
              {v === 'both' ? 'Both' : parts[v]!.name}
            </button>
          ))}
        </div>
      </section>
      {parts.map((p, i) => (
        <section key={i} aria-label={`Guitar ${i + 1}`}>
          <label className="field">
            Name
            <input
              value={p.name}
              maxLength={40}
              onChange={(e) => props.onRename(i, e.target.value)}
            />
          </label>
          <div className="row">
            <button
              type="button"
              aria-pressed={!!muted[i]}
              onClick={() => props.onMuted(muted.map((m, k) => (k === i ? !m : m)))}
            >
              Mute
            </button>
            <button
              type="button"
              aria-pressed={solo(i)}
              onClick={() => props.onMuted(solo(i) ? [false, false] : [i !== 0, i !== 1])}
            >
              Solo
            </button>
            <button
              type="button"
              onClick={() => props.onRefinger(i)}
              title="Same notes, easier hand positions"
            >
              Rework fingering
            </button>
            {draft && file(i, 'Use a file')}
            <button type="button" onClick={() => props.onDelete(i)}>
              Delete guitar
            </button>
          </div>
        </section>
      ))}
      <p className="hint">
        Mute and solo change the tab sound. A recording or video always plays in full.
      </p>
      <section>
        <h2>Move notes across</h2>
        <p>Press G to send the note at the cursor to the other guitar, or Shift+G for the beat.</p>
        <div className="loop">
          Bars
          <input
            type="number"
            aria-label="Move from bar"
            min={1}
            max={bars}
            value={from + 1}
            onChange={(e) => setFrom(bar(e.target.value))}
          />
          to
          <input
            type="number"
            aria-label="Move to bar"
            min={1}
            max={bars}
            value={to + 1}
            onChange={(e) => setTo(bar(e.target.value))}
          />
        </div>
        <div className="row">
          {parts.map((p, i) => (
            <button
              key={i}
              type="button"
              onClick={() => props.onMoveBars(i, Math.min(from, to), Math.max(from, to))}
            >
              {p.name} to {other(i)}
            </button>
          ))}
        </div>
        <button type="button" onClick={props.onSwap}>
          Swap the two guitars
        </button>
      </section>
      {draft && (
        <section>
          <h2>Splitting</h2>
          {split && (
            <>
              <p>
                {Math.round(leanShare(heard!.hearing.notes) * 100)}% of what was heard leans to one
                side. The rest is in the middle, which is often singing or bass.
              </p>
              <label className="field">
                Notes from the middle
                <select
                  value={draft.center}
                  onChange={(e) => props.onCenter(e.target.value as CenterNotes)}
                >
                  <option value="out">Leave out</option>
                  <option value="first">Add to {parts[0]!.name}, marked to check</option>
                  <option value="second">Add to {parts[1]!.name}, marked to check</option>
                </select>
              </label>
            </>
          )}
          {!split && props.hasAudio && (
            <button type="button" onClick={props.onSplit}>
              Split by left and right
            </button>
          )}
          <button type="button" onClick={props.onCombine}>
            Put everything on one guitar
          </button>
          <p className="hint">These lay the tab out again and replace edits.</p>
        </section>
      )}
    </>
  );
}
