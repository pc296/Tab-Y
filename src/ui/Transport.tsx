import { useState, type RefObject } from 'react';
import type { SourceKind, TabPlayer } from '../player/tab-player';
import { clock } from './util';

const SPEEDS = [0.25, 0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5];
const ZOOMS = [0.7, 0.85, 1, 1.2, 1.5, 2];

export function Transport(props: {
  ready: boolean;
  playing: boolean;
  pos: { ms: number; end: number; bar: number };
  source: SourceKind;
  hasAudio: boolean;
  hasVideo: boolean;
  barCount: number;
  range: { from: number; to: number } | null;
  notation: boolean;
  zoom: number;
  player: RefObject<TabPlayer | null>;
  onSource: (s: SourceKind) => void;
  onNotation: (on: boolean) => void;
  onZoom: (z: number) => void;
}) {
  const { player, range, pos } = props;
  const [speed, setSpeed] = useState(1);
  const [loop, setLoop] = useState(false);
  const [click, setClick] = useState(false);
  const [countIn, setCountIn] = useState(false);
  const outside = props.source !== 'tab';

  const loopTo = (from: number, to: number) => {
    const last = props.barCount - 1;
    const a = Math.min(last, Math.max(0, from));
    player.current?.setLoopBars({ from: a, to: Math.min(last, Math.max(a, to)) });
  };
  const sources: [SourceKind, string, boolean][] = [
    ['tab', 'Tab', true],
    ['recording', 'Recording', props.hasAudio],
    ['video', 'YouTube', props.hasVideo],
  ];

  return (
    <footer className="transport" aria-label="Playback">
      <button
        type="button"
        className="play primary"
        disabled={!props.ready}
        onClick={() => player.current?.playPause()}
        title="Play or pause (Space)"
      >
        {props.playing ? 'Pause' : 'Play'}
      </button>
      <button type="button" onClick={() => player.current?.stop()}>
        Stop
      </button>
      <div className="time" data-testid="time">
        Bar {pos.bar + 1}
        <span>
          {clock(pos.ms)} of {clock(pos.end)}
        </span>
      </div>
      <div className="seg" role="group" aria-label="What you hear">
        {sources.map(([k, label, on]) => (
          <button
            key={k}
            type="button"
            className={on ? '' : 'faint'}
            aria-pressed={props.source === k}
            onClick={() => props.onSource(k)}
          >
            {label}
          </button>
        ))}
      </div>
      {outside && (
        <label className="tick" key={props.source}>
          <input
            type="checkbox"
            onChange={(e) => player.current?.setTabVolume(e.target.checked ? 0.7 : 0)}
          />
          Tab sound too
        </label>
      )}
      <label className="inline">
        Speed
        <select
          value={speed}
          onChange={(e) => {
            const s = Number(e.target.value);
            setSpeed(s);
            player.current?.setSpeed(s);
          }}
        >
          {SPEEDS.map((s) => (
            <option key={s} value={s}>
              {Math.round(s * 100)}%
            </option>
          ))}
        </select>
      </label>
      <div className="loop">
        <label className="tick" title="Drag across the tab to choose what repeats">
          <input
            type="checkbox"
            checked={loop}
            onChange={(e) => {
              const on = e.target.checked;
              setLoop(on);
              player.current?.setLoop(on);
              if (on && !range) loopTo(pos.bar, pos.bar + 3);
              if (!on) player.current?.setLoopBars(null);
            }}
          />
          Loop
        </label>
        {loop && range && (
          <>
            <input
              type="number"
              aria-label="Loop from bar"
              min={1}
              max={props.barCount}
              value={range.from + 1}
              onChange={(e) => loopTo(Number(e.target.value) - 1, range.to)}
            />
            to
            <input
              type="number"
              aria-label="Loop to bar"
              min={1}
              max={props.barCount}
              value={range.to + 1}
              onChange={(e) => loopTo(range.from, Number(e.target.value) - 1)}
            />
          </>
        )}
      </div>
      <label className="tick">
        <input
          type="checkbox"
          checked={click}
          onChange={(e) => {
            setClick(e.target.checked);
            player.current?.setMetronome(e.target.checked);
          }}
        />
        Click
      </label>
      {!outside && (
        <label className="tick">
          <input
            type="checkbox"
            checked={countIn}
            onChange={(e) => {
              setCountIn(e.target.checked);
              player.current?.setCountIn(e.target.checked);
            }}
          />
          Count in
        </label>
      )}
      <span className="gap" />
      <label className="tick">
        <input
          type="checkbox"
          checked={props.notation}
          onChange={(e) => props.onNotation(e.target.checked)}
        />
        Notation
      </label>
      <label className="inline">
        Size
        <select value={props.zoom} onChange={(e) => props.onZoom(Number(e.target.value))}>
          {ZOOMS.map((z) => (
            <option key={z} value={z}>
              {Math.round(z * 100)}%
            </option>
          ))}
        </select>
      </label>
    </footer>
  );
}
