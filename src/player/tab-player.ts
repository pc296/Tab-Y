/** Everything that touches alphaTab at run time. */
import * as alphaTab from '@coderline/alphatab';
import type { Position, TabScore } from '../domain/score';
import type { SyncPoint } from '../domain/sync';
import type { Media } from './media';
import { flatSync, toAlphaTab } from './to-alphatab';

export type SourceKind = 'tab' | 'recording' | 'video';

export interface PlayerEvents {
  onReady(): void;
  onPlaying(playing: boolean): void;
  onPosition(ms: number, endMs: number, bar: number): void;
  onPick(p: Position): void;
  onRange(range: { from: number; to: number } | null): void;
  onError(message: string): void;
  onRendered(): void;
}

export interface PlayerView {
  notation: boolean;
  zoom: number;
  unsureBelow: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const PLAYING = 1;

export class TabPlayer {
  readonly api: alphaTab.AlphaTabApi;
  private score: TabScore | null = null;
  private media: Media | null = null;
  private source: SourceKind = 'tab';
  private sync: SyncPoint[] = [];
  private speed = 1;
  private fromMedia = false;
  private disposed = false;

  constructor(
    private readonly host: HTMLElement,
    scroller: HTMLElement,
    private readonly events: PlayerEvents,
    private view: PlayerView,
  ) {
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => css.getPropertyValue(n).trim();
    const font = v('--font');
    this.api = new alphaTab.AlphaTabApi(host, {
      core: {
        fontDirectory: new URL('font/', document.baseURI).href,
        includeNoteBounds: true,
        logLevel: alphaTab.LogLevel.Warning,
      },
      display: {
        scale: view.zoom,
        staveProfile: view.notation ? alphaTab.StaveProfile.ScoreTab : alphaTab.StaveProfile.Tab,
        padding: [28, 24, 28, 24],
        resources: {
          staffLineColor: v('--string'),
          barSeparatorColor: v('--stripe'),
          mainGlyphColor: v('--ink'),
          secondaryGlyphColor: v('--stripe'),
          scoreInfoColor: v('--ink'),
          barNumberColor: v('--stripe'),
          tablatureFont: `600 14px ${font}`,
          titleFont: `600 26px ${font}`,
          subTitleFont: `400 16px ${font}`,
          wordsFont: `400 14px ${font}`,
          effectFont: `500 12px ${font}`,
          barNumberFont: `500 11px ${font}`,
          copyrightFont: `400 11px ${font}`,
        },
      },
      notation: { rhythmMode: alphaTab.TabRhythmMode.ShowWithBars },
      player: {
        playerMode: alphaTab.PlayerMode.EnabledSynthesizer,
        soundFont: new URL('soundfont/sonivox.sf3', document.baseURI).href,
        scrollElement: scroller,
        scrollOffsetY: -40,
        enableAnimatedBeatCursor: true,
      },
    } as unknown as alphaTab.json.SettingsJson);

    const fonts = this.api.settings.display.resources.elementFonts;
    const label = alphaTab.model.Font.fromJson(`500 12px ${font}`)!;
    for (const e of [alphaTab.NotationElement.GuitarTuning, alphaTab.NotationElement.TrackNames])
      fonts.set(e, label);

    const a = this.api;
    a.playerReady.on(() => events.onReady());
    a.soundFontLoadFailed.on(() =>
      events.onError('The guitar sound could not be loaded. Check your connection and reload.'),
    );
    a.playerStateChanged.on((e) => events.onPlaying(e.state === PLAYING));
    a.playerPositionChanged.on((e) => {
      const beat = a.tickCache?.findBeat(new Set([0]), e.currentTick)?.beat;
      events.onPosition(e.currentTime, e.endTime, beat?.voice.bar.index ?? 0);
    });
    a.playbackRangeChanged.on((e) => {
      const r = e.playbackRange;
      if (!r) return events.onRange(null);
      const from = this.barAtTick(r.startTick);
      const to = this.barAtTick(Math.max(r.startTick, r.endTick - 1));
      events.onRange({ from, to });
    });
    a.error.on((e) => {
      console.error(e);
      events.onError('This tab could not be drawn. Undo the last change.');
    });
    a.postRenderFinished.on(() => events.onRendered());
    host.addEventListener('mousedown', this.pick, { capture: true });
  }

  private pick = (e: MouseEvent): void => {
    const look = this.api.boundsLookup;
    const surface = this.host.querySelector('.at-surface');
    if (e.button !== 0 || !look || !surface || !this.score) return;
    const r = surface.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const beat = look.getBeatAtPos(x, y);
    if (!beat) return;
    const b = this.tabBounds(beat);
    if (!b) return;
    const lines = this.score.tuning.length;
    let string = 1;
    for (let i = 0; i < lines; i++)
      if (Math.abs(b.barBounds.getLineY(i) - y) < Math.abs(b.barBounds.getLineY(string - 1) - y))
        string = i + 1;
    this.events.onPick({ bar: beat.voice.bar.index, beat: beat.index, string });
  };

  /** The tab staff is always the lowest one drawn. */
  private tabBounds(beat: alphaTab.model.Beat): alphaTab.rendering.BeatBounds | null {
    const all = this.api.boundsLookup?.findBeats(beat);
    if (!all?.length) return null;
    return all.reduce((m, b) => (b.barBounds.visualBounds.y > m.barBounds.visualBounds.y ? b : m));
  }

  private beatAt(p: Position): alphaTab.model.Beat | undefined {
    return this.api.score?.tracks[0]?.staves[0]?.bars[p.bar]?.voices[0]?.beats[p.beat];
  }

  /** Where a string of a beat is on screen, for the edit cursor. */
  boxOf(p: Position): Box | null {
    const beat = this.beatAt(p);
    const b = beat && this.tabBounds(beat);
    if (!b) return null;
    const gap = b.barBounds.getLineY(1) - b.barBounds.getLineY(0);
    const y = b.barBounds.getLineY(p.string - 1);
    const w = Math.max(18 * this.view.zoom, gap * 1.4);
    return { x: b.onNotesX - w / 2, y: y - gap * 0.62, w, h: gap * 1.24 };
  }

  setScore(score: TabScore, sync: SyncPoint[], firstChangedBar?: number): void {
    this.score = score;
    this.sync = sync;
    const color = getComputedStyle(document.documentElement).getPropertyValue('--check').trim();
    const model = toAlphaTab(score, this.api.settings, {
      unsureBelow: this.view.unsureBelow,
      colors: { unsure: color },
      sync: this.source === 'tab' ? [] : sync,
    });
    const tick = this.api.tickPosition;
    this.api.renderScore(model, [0], {
      reuseViewport: true,
      ...(firstChangedBar === undefined ? {} : { firstChangedMasterBar: firstChangedBar }),
    });
    if (tick > 0 && tick < this.api.endTick) this.api.tickPosition = tick;
  }

  setSync(sync: SyncPoint[]): void {
    this.sync = sync;
    if (this.source === 'tab' || !this.api.score || !this.score) return;
    this.api.score.applyFlatSyncPoints(flatSync(sync, this.score.bars.length));
    this.api.updateSyncPoints();
  }

  setView(view: PlayerView): void {
    const redraw = view.unsureBelow !== this.view.unsureBelow;
    this.view = view;
    this.api.settings.display.scale = view.zoom;
    this.api.settings.display.staveProfile = view.notation
      ? alphaTab.StaveProfile.ScoreTab
      : alphaTab.StaveProfile.Tab;
    this.api.updateSettings();
    if (redraw && this.score) this.setScore(this.score, this.sync);
    else this.api.render();
  }

  setSource(kind: SourceKind, media: Media | null, sync: SyncPoint[]): void {
    this.api.pause();
    if (this.media) {
      this.media.pause();
      this.media.listener = null;
    }
    this.source = kind;
    this.media = media;
    this.api.settings.player.playerMode =
      kind === 'tab'
        ? alphaTab.PlayerMode.EnabledSynthesizer
        : alphaTab.PlayerMode.EnabledExternalMediaWithSynthesizer;
    this.api.updateSettings();
    if (media) this.connect(media);
    if (this.score) this.setScore(this.score, sync);
    this.api.playbackSpeed = this.speed;
  }

  private connect(media: Media): void {
    const out = this.api.player!.output as unknown as alphaTab.synth.IExternalMediaSynthOutput;
    out.handler = {
      get backingTrackDuration() {
        return media.durationMs;
      },
      get playbackRate() {
        return 1;
      },
      set playbackRate(r: number) {
        media.setRate(r);
      },
      get masterVolume() {
        return 1;
      },
      set masterVolume(v: number) {
        media.setVolume(v);
      },
      seekTo: (ms) => media.seek(ms),
      play: () => {
        if (!this.fromMedia) media.play();
      },
      pause: () => {
        if (!this.fromMedia) media.pause();
      },
    };
    media.listener = {
      onTime: (ms) => out.updatePosition(ms),
      onPlaying: (on) => {
        // The video has its own play button, so follow it as well as lead it.
        this.fromMedia = true;
        if (on) this.api.play();
        else this.api.pause();
        this.fromMedia = false;
      },
      onError: (m) => this.events.onError(m),
    };
  }

  playPause(): void {
    this.api.playPause();
  }
  pause(): void {
    this.api.pause();
  }
  stop(): void {
    this.api.stop();
  }
  setSpeed(s: number): void {
    this.speed = s;
    this.api.playbackSpeed = s;
  }
  setTabVolume(v: number): void {
    this.api.synthesizerVolume = v;
  }
  setMetronome(on: boolean): void {
    this.api.metronomeVolume = on ? 1 : 0;
  }
  setCountIn(on: boolean): void {
    this.api.countInVolume = on ? 1 : 0;
  }
  setLoop(on: boolean): void {
    this.api.isLooping = on;
  }
  setLoopBars(range: { from: number; to: number } | null): void {
    const bars = this.api.score?.masterBars;
    if (!range || !bars) {
      this.api.playbackRange = null;
      return;
    }
    const end = bars[range.to]!;
    this.api.playbackRange = {
      startTick: bars[range.from]!.start,
      endTick: end.start + end.calculateDuration(),
    } as alphaTab.synth.PlaybackRange;
  }
  goToBar(bar: number): void {
    const b = this.api.score?.masterBars[bar];
    if (b) this.api.tickPosition = b.start;
  }
  playBeat(p: Position): void {
    const b = this.beatAt(p);
    if (b?.notes.length && this.api.playerState !== PLAYING) this.api.playBeat(b);
  }
  scrollTo(p: Position): void {
    const box = this.boxOf(p);
    const el = this.api.settings.player.scrollElement as HTMLElement;
    if (!box) return;
    const top = box.y - el.scrollTop;
    if (top < 60 || top > el.clientHeight - 120)
      el.scrollTo({ top: Math.max(0, box.y - el.clientHeight / 3) });
  }
  print(): void {
    this.api.print();
  }
  private barAtTick(tick: number): number {
    const bars = this.api.score?.masterBars ?? [];
    let i = 0;
    while (i + 1 < bars.length && bars[i + 1]!.start <= tick) i++;
    return i;
  }
  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.host.removeEventListener('mousedown', this.pick, { capture: true });
    if (this.media) this.media.listener = null;
    this.api.destroy();
  }
}
