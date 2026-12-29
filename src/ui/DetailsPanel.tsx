import { useMemo, useState } from 'react';
import type { Song } from '../domain/song';
import { findPreset, pitchName, TUNINGS } from '../domain/tuning';
import { library } from '../library/db';
import type { Doc, HearingRecord } from '../library/types';
import { guessTuning } from '../transcribe/tuning-guess';
import { useLiveQuery } from './live-query';

export function DetailsPanel(props: {
  song: Song;
  /** The guitar whose tuning is shown. */
  part: number;
  heard: HearingRecord | null;
  tabId: string;
  onMeta: (m: { title?: string; artist?: string }) => void;
  onRetune: (tuning: number[], capo: number, mode: 'keepPitch' | 'keepFrets') => void;
  onRestore: (d: Doc) => void;
}) {
  const { heard } = props;
  const { song } = props;
  const score = song.parts[props.part]!;
  const [tuning, setTuning] = useState(score.tuning);
  const [capo, setCapo] = useState(score.capo);
  const versions = useLiveQuery(() =>
    library.versions.where('tabId').equals(props.tabId).reverse().toArray(),
  );
  const guess = useMemo(() => (heard ? guessTuning(heard.hearing.notes) : null), [heard]);
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const changed = tuning.join() !== score.tuning.join() || capo !== score.capo;
  return (
    <>
      <section>
        <h2>Song</h2>
        <label className="field">
          Title
          <input
            value={song.title}
            maxLength={200}
            onChange={(e) => props.onMeta({ title: e.target.value })}
          />
        </label>
        <label className="field">
          Artist
          <input
            value={song.artist}
            maxLength={200}
            onChange={(e) => props.onMeta({ artist: e.target.value })}
          />
        </label>
      </section>
      <section>
        <h2>Tuning and capo{song.parts.length > 1 && ` for ${score.name}`}</h2>
        {guess && (
          <p>
            This recording sounds like {guess.preset.name}. Notes that match its open strings make
            up {pct(guess.share)} of what was heard, against {pct(guess.runnerUp.share)} for{' '}
            {guess.runnerUp.preset.name}.{!guess.clear && ' That is close, so trust your ear.'}
          </p>
        )}
        <label className="field">
          Tuning
          <select
            value={findPreset(tuning)?.id ?? 'custom'}
            onChange={(e) => {
              const t = TUNINGS.find((x) => x.id === e.target.value);
              if (t) setTuning(t.pitches);
            }}
          >
            {TUNINGS.filter((t) => t.pitches.length === score.tuning.length).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value="custom" disabled>
              Custom
            </option>
          </select>
        </label>
        <div className="strings">
          {tuning.map((p, i) => (
            <label key={i}>
              {i + 1}
              <select
                aria-label={`String ${i + 1}`}
                value={p}
                onChange={(e) =>
                  setTuning(tuning.map((x, k) => (k === i ? Number(e.target.value) : x)))
                }
              >
                {Array.from({ length: 53 }, (_, k) => 20 + k).map((m) => (
                  <option key={m} value={m}>
                    {pitchName(m)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <label className="field">
          Capo
          <select value={capo} onChange={(e) => setCapo(Number(e.target.value))}>
            <option value={0}>None</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>
                Fret {i + 1}
              </option>
            ))}
          </select>
        </label>
        {changed && (
          <>
            <button
              type="button"
              className="primary"
              onClick={() => props.onRetune(tuning, capo, 'keepPitch')}
            >
              Change and keep the sound
            </button>
            <p className="hint">Works out new frets so the tab still matches the recording.</p>
            <button type="button" onClick={() => props.onRetune(tuning, capo, 'keepFrets')}>
              Change and keep the fret numbers
            </button>
            <p className="hint">The tab will sound higher or lower.</p>
          </>
        )}
      </section>
      {!!versions?.length && (
        <section>
          <h2>Earlier versions</h2>
          <ul className="versions">
            {versions.map((v) => (
              <li key={v.id}>
                <span>
                  {new Date(v.savedAt).toLocaleString([], {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </span>
                <button type="button" onClick={() => props.onRestore(v.doc)}>
                  Go back to this
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
