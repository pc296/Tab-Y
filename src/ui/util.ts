export function download(data: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function safeName(s: string): string {
  return (
    s
      .replace(/[^\p{L}\p{N} ._-]+/gu, '')
      .trim()
      .slice(0, 80) || 'Untitled'
  );
}

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "Song(1).mp3" becomes "Song". */
export function titleFromFile(name: string): string {
  return (
    name
      .replace(/\.[^.]+$/, '')
      .replace(/\s*\(\d+\)$/, '')
      .replace(/_/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Untitled'
  );
}

export const isAudio = (f: File) =>
  f.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|flac|ogg|opus)$/i.test(f.name);
export const isBackup = (f: File) => /\.json$/i.test(f.name);
export const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
