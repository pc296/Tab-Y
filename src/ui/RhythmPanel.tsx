import { useRef, useState } from 'react';
import type { Doc, HearingRecord } from '../library/types';
import type { DraftSettings, Grid } from '../transcribe/types';

const SIGS: [number, number][] = [
  [4, 4],
  [3, 4],
  [2, 4],
  [5, 4],
  [6, 8],
  [12, 8],
];
const TAP_RESET_MS = 2500;
const TAPS_NEEDED = 5;

function TapTempo({ onTempo }: { onTempo: (bpm: number) => void }) {
  const taps = useRef<number[]>([]);
  const [count, setCount] = useState(0);
  const tap = (t: number) => {
    const list = taps.current;
    if (list.length && t - list[list.length - 1]! > TAP_RESET_MS) list.length = 0;
    list.push(t);
    setCount(list.length);
    if (list.length >= TAPS_NEEDED)
      onTempo(Math.round((120000 * (list.length - 1)) / (t - list[0]!)) / 2);
  };
  return (
    <button
      type="button"
      className="tap"
      onPointerDown={(e) => tap(e.timeStamp)}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) tap(e.timeStamp);
      }}
    >
      {count > 0 && count < TAPS_NEEDED
        ? `Keep tapping (${TAPS_NEEDED - count} more)`
        : 'Tap the beat here'}
    </button>
  );
}

export function RhythmPanel(props: {
  doc: Doc;
  heard: HearingRecord | null;
  bar: number;
  onRedraft: (change: Partial<DraftSettings>) => void;
  onTempo: (bpm: number) => void;
  onTimeSig: (sig: [number, number]) => void;
}) {
  const { doc, heard, onRedraft: set } = props;
  const st = doc.draft;

  if (!heard || !st)
    return (
      <>
        <section>
          <h2>Tempo</h2>
          <label className="field">
            Beats per minute
            <input
              type="number"
              min={20}
              max={400}
              defaultValue={doc.score.tempoBpm}
              key={doc.score.tempoBpm}
              onBlur={(e) => {
                const v = Math.round(Number(e.target.value));
                if (v >= 20 && v <= 400 && v !== doc.score.tempoBpm) props.onTempo(v);
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </label>
          <TapTempo onTempo={(b) => props.onTempo(Math.min(400, Math.max(20, Math.round(b))))} />
        </section>
        <section>
          <h2>Time signature</h2>
          <p>Changes bar {props.bar + 1} and the matching bars after it.</p>
          <Signatures
            value={doc.score.parts[0]!.bars[props.bar]!.timeSig}
            onPick={props.onTimeSig}
          />
        </section>
      </>
    );

  const options = [...new Set([...heard.tempos, st.tempoBpm].map((t) => Math.round(t)))].sort(
    (a, b) => a - b,
  );
  return (
    <>
      <section>
        <h2>Get the beat right first</h2>
        <p>
          If the bars look wrong, try another tempo. Or play the recording and tap along where you
          would tap your foot.
        </p>
        <div className="row" role="group" aria-label="Tempo">
          {options.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={Math.round(st.tempoBpm) === t}
              onClick={() => set({ tempoBpm: heard.tempos.find((x) => Math.round(x) === t) ?? t })}
            >
              {t}
            </button>
          ))}
        </div>
        <TapTempo onTempo={(b) => set({ tempoBpm: Math.min(240, Math.max(40, b)) })} />
      </section>
      <section>
        <h2>Bars</h2>
        <Signatures value={st.timeSig} onPick={(timeSig) => set({ timeSig, beatShift: 0 })} />
        <p>If bar 1 starts on the wrong beat:</p>
        <div className="row">
          <button type="button" onClick={() => set({ beatShift: st.beatShift - 1 })}>
            Move bar lines back
          </button>
          <button type="button" onClick={() => set({ beatShift: st.beatShift + 1 })}>
            Forward
          </button>
        </div>
      </section>
      <section>
        <h2>Detail</h2>
        <label className="field">
          Shortest note
          <select value={st.grid} onChange={(e) => set({ grid: e.target.value as Grid })}>
            <option value="eighth">8ths (simpler)</option>
            <option value="sixteenth">16ths</option>
            <option value="triplet">8th triplets (swing, shuffle)</option>
          </select>
        </label>
        <label className="field">
          Notes to keep
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={st.sensitivity}
            aria-valuetext={`${Math.round(st.sensitivity * 100)}%`}
            onChange={(e) => set({ sensitivity: Number(e.target.value) })}
          />
          <span className="ends">
            <span>Only the clearest</span>
            <span>Everything heard</span>
          </span>
        </label>
        <p className="hint">
          These controls lay the tab out again, so use them before you edit by hand.
        </p>
      </section>
    </>
  );
}

function Signatures(props: { value: [number, number]; onPick: (s: [number, number]) => void }) {
  return (
    <div className="grid3" role="group" aria-label="Time signature">
      {SIGS.map((s) => (
        <button
          key={s.join('/')}
          type="button"
          aria-pressed={s.join() === props.value.join()}
          onClick={() => props.onPick(s)}
        >
          {s.join('/')}
        </button>
      ))}
    </div>
  );
}
