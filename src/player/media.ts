/** Outside sound sources that alphaTab's cursor can follow: a recording or a YouTube video. */
export interface MediaListener {
  onTime(ms: number): void;
  onPlaying(playing: boolean): void;
  onError(message: string): void;
}

export interface Media {
  readonly durationMs: number;
  readonly timeMs: number;
  listener: MediaListener | null;
  play(): void;
  pause(): void;
  seek(ms: number): void;
  setRate(rate: number): void;
  setVolume(v: number): void;
  destroy(): void;
}

const TICK_MS = 40;

export class RecordingMedia implements Media {
  listener: MediaListener | null = null;
  private readonly el = new Audio();
  private readonly url: string;
  private timer = 0;

  constructor(blob: Blob) {
    this.url = URL.createObjectURL(blob);
    this.el.preload = 'auto';
    this.el.preservesPitch = true;
    this.el.src = this.url;
    this.el.onplay = () => {
      this.listener?.onPlaying(true);
      window.clearInterval(this.timer);
      this.timer = window.setInterval(() => this.listener?.onTime(this.timeMs), TICK_MS);
    };
    this.el.onpause = () => {
      window.clearInterval(this.timer);
      this.listener?.onTime(this.timeMs);
      this.listener?.onPlaying(false);
    };
    this.el.onseeked = () => this.listener?.onTime(this.timeMs);
    this.el.onerror = () => this.listener?.onError('The recording could not be played.');
  }
  get durationMs() {
    return Number.isFinite(this.el.duration) ? this.el.duration * 1000 : 0;
  }
  get timeMs() {
    return this.el.currentTime * 1000;
  }
  play() {
    this.el.play().catch((e: unknown) => {
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        this.listener?.onError('The browser blocked playback. Press play again.');
    });
  }
  pause() {
    this.el.pause();
  }
  seek(ms: number) {
    this.el.currentTime = Math.max(0, ms / 1000);
  }
  setRate(rate: number) {
    this.el.playbackRate = rate;
  }
  setVolume(v: number) {
    this.el.volume = Math.min(1, Math.max(0, v));
  }
  destroy() {
    window.clearInterval(this.timer);
    this.listener = null;
    this.el.pause();
    this.el.removeAttribute('src');
    URL.revokeObjectURL(this.url);
  }
}

/* The parts of YouTube's IFrame Player API used here. */
interface YTPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(s: number, allowSeekAhead: boolean): void;
  setPlaybackRate(r: number): void;
  setVolume(v: number): void;
  getCurrentTime(): number;
  getDuration(): number;
  destroy(): void;
}
interface YTNamespace {
  Player: new (el: HTMLElement, opts: unknown) => YTPlayer;
}
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<YTNamespace> | null = null;
function loadYouTube(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  api ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => {
      api = null;
      s.remove();
      reject(new Error('YouTube could not be reached. Check your connection.'));
    };
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!);
    document.head.append(s);
  });
  return api;
}

export function parseVideoId(input: string): string | null {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  let id: string | null | undefined = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com')
    id = u.searchParams.get('v') ?? /^\/(?:embed|shorts|live)\/([^/]+)/.exec(u.pathname)?.[1];
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

const YT_ERRORS: Record<number, string> = {
  2: 'That video link is not valid.',
  5: 'This video cannot be played here.',
  100: 'This video is private or was removed.',
  101: 'The owner does not allow this video to play on other sites. Try another video.',
  150: 'The owner does not allow this video to play on other sites. Try another video.',
  153: 'YouTube refused to play the video from this address.',
};

export class YouTubeMedia implements Media {
  listener: MediaListener | null = null;
  private player: YTPlayer | null = null;
  private ready = false;
  private timer = 0;
  private pendingSeek: number | null = null;
  private started = false;
  /** True when Tab-y, not the person, pressed play. */
  private asked = false;
  private gone = false;
  private rate = 1;

  constructor(host: HTMLElement, videoId: string, onReady: () => void) {
    loadYouTube().then(
      (YT) => {
        if (this.gone) return;
        const el = document.createElement('div');
        host.replaceChildren(el);
        this.player = new YT.Player(el, {
          host: 'https://www.youtube-nocookie.com',
          videoId,
          width: '100%',
          height: '100%',
          playerVars: { playsinline: 1, rel: 0, origin: location.origin },
          events: {
            onReady: () => {
              this.ready = true;
              this.player!.setPlaybackRate(this.rate);
              onReady();
            },
            onStateChange: (e: { data: number }) => this.state(e.data),
            onError: (e: { data: number }) =>
              this.listener?.onError(YT_ERRORS[e.data] ?? 'YouTube could not play this video.'),
          },
        });
      },
      (e: Error) => this.listener?.onError(e.message),
    );
  }
  private state(s: number) {
    window.clearInterval(this.timer);
    if (s === 1) {
      this.started = true;
      // If the person started the video themselves, stay where they put it.
      if (this.pendingSeek !== null && this.asked)
        this.player!.seekTo(this.pendingSeek / 1000, true);
      this.pendingSeek = null;
      this.asked = false;
      this.timer = window.setInterval(() => this.listener?.onTime(this.timeMs), TICK_MS);
      this.listener?.onPlaying(true);
    } else if (s === 0 || s === 2) {
      this.listener?.onTime(this.timeMs);
      this.listener?.onPlaying(false);
    }
  }
  get durationMs() {
    return this.ready ? this.player!.getDuration() * 1000 : 0;
  }
  get timeMs() {
    return this.ready ? this.player!.getCurrentTime() * 1000 : 0;
  }
  play() {
    if (!this.ready) return;
    this.asked = true;
    this.player!.playVideo();
  }
  pause() {
    if (this.ready) this.player!.pauseVideo();
  }
  seek(ms: number) {
    // Seeking an unstarted video would start it, so hold the position until play.
    if (this.ready && this.started) this.player!.seekTo(Math.max(0, ms) / 1000, true);
    else this.pendingSeek = Math.max(0, ms);
  }
  setRate(rate: number) {
    this.rate = rate;
    if (this.ready) this.player!.setPlaybackRate(rate);
  }
  setVolume(v: number) {
    if (this.ready) this.player!.setVolume(Math.round(v * 100));
  }
  destroy() {
    this.gone = true;
    this.listener = null;
    window.clearInterval(this.timer);
    this.player?.destroy();
  }
}
