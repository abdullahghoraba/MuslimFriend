/**
 * One playable item for the player's queue, playlists and likes: a sura of a reciter, an ibtihal, a nasheed...
 * Kept whole (title, artist, address) so a playlist still plays without looking anything up.
 */
export interface Track {
  /** Stable: "sura:<moshaf>:<sura>", "ia:<archive.org item>/<file>" or "radio:<id>". */
  id: string;
  title: string;
  artist: string;
  album?: string;
  /** Streamed over https when not on the phone. */
  url: string;
  /** Seconds, when known. */
  duration?: number;
  /** Bytes, when known. */
  size?: number;
  /** What the artwork shows: "reciter:<id>", "artist:<id>", "radio" or a section ("ibtihalat", "kids"...). */
  art?: string;
  /** A live stream (radio): no seeking, no download. */
  live?: boolean;
}

export type RepeatMode = 'off' | 'all' | 'one';

/** A short, stable file name for a track's id (FNV-1a, hex). */
export function trackKey(id: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  let h2 = 0;
  for (let i = id.length - 1; i >= 0; i--) h2 = (Math.imul(h2, 31) + id.charCodeAt(i)) >>> 0;
  return h.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

/** "sura:123:2" → { moshaf: 123, sura: 2 }. */
export function suraOfTrack(id: string): { moshaf: number; sura: number } | null {
  const m = /^sura:(\d+):(\d+)$/.exec(id);
  return m ? { moshaf: Number(m[1]), sura: Number(m[2]) } : null;
}

/** The list with [first] at the front and the others in random order. */
export function shuffled<T>(list: readonly T[], first: number, random: () => number = Math.random): T[] {
  const rest = list.filter((_, i) => i !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return first >= 0 && first < list.length ? [list[first], ...rest] : rest;
}

/** 3:05, 1:02:09. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return `${h ? h + ':' : ''}${h ? String(m).padStart(2, '0') : m}:${String(sec).padStart(2, '0')}`;
}
