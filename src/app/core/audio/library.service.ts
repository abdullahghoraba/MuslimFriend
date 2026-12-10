import { Injectable, computed, inject, signal } from '@angular/core';
import { SettingsService } from '../services/settings.service';
import { searchMatches } from '../util/search';
import { Track } from './track';

/** A section of the audio library. */
export type LibrarySectionId = 'ibtihalat' | 'recitations' | 'anasheed' | 'kids';

interface RawTrack {
  /** Title (Arabic, or as published). */
  t: string;
  /** Index into the artist's archive.org items. */
  i: number;
  /** File name in the item. */
  f: string;
  /** Seconds. */
  d: number;
  /** Bytes. */
  s: number;
}

export interface LibraryArtist {
  id: string;
  ar: string;
  en: string;
  /** archive.org items the files come from. */
  items: string[];
  /** Every item is marked public domain on archive.org. */
  pd: boolean;
  tracks: RawTrack[];
}

export interface LibrarySection {
  id: LibrarySectionId;
  artists: LibraryArtist[];
}

interface Library {
  fetched: string;
  sections: LibrarySection[];
}

const ARCHIVE = 'https://archive.org/download/';

/**
 * Ibtihalat and tawashih, recitations by sheikhs whose recordings are not one file per sura, and anasheed without
 * music (assets/audio/library.json, built by scripts/build-audio-library.mjs from archive.org). Streamed only when
 * played; any track can be downloaded.
 */
@Injectable({ providedIn: 'root' })
export class LibraryService {
  private readonly settings = inject(SettingsService);
  private readonly data = signal<Library | null>(null);
  private loading?: Promise<void>;

  readonly ready = computed(() => this.data() !== null);
  readonly sections = computed(() => this.data()?.sections ?? []);

  load(): Promise<void> {
    this.loading ??= fetch('assets/audio/library.json')
      .then((r) => r.json() as Promise<Library>)
      .then((d) => this.data.set(d))
      .catch((e) => {
        this.loading = undefined;
        throw e;
      });
    return this.loading;
  }

  section(id: string): LibrarySection | undefined {
    return this.sections().find((s) => s.id === id);
  }

  artist(id: string): LibraryArtist | undefined {
    for (const s of this.sections()) {
      const a = s.artists.find((x) => x.id === id);
      if (a) return a;
    }
    return undefined;
  }

  sectionOf(artistId: string): LibrarySectionId | undefined {
    return this.sections().find((s) => s.artists.some((a) => a.id === artistId))?.id;
  }

  /** The artist's name in the reader's language (Arabic for Arabic, the transliteration otherwise). */
  artistName(a: Pick<LibraryArtist, 'ar' | 'en'>): string {
    return this.settings.settings().language === 'ar' ? a.ar : a.en;
  }

  tracks(a: LibraryArtist): Track[] {
    const name = this.artistName(a);
    return a.tracks.map((t) => ({
      id: `ia:${a.items[t.i]}/${t.f}`,
      title: t.t,
      artist: name,
      url: ARCHIVE + a.items[t.i] + '/' + encodeURIComponent(t.f),
      duration: t.d || undefined,
      size: t.s || undefined,
      art: 'artist:' + a.id,
    }));
  }

  /** Total minutes of an artist's tracks. */
  minutes(a: LibraryArtist): number {
    return Math.round(a.tracks.reduce((s, t) => s + t.d, 0) / 60);
  }

  /** Tracks of every artist whose title or artist matches, best first, at most [limit]. */
  search(query: string, limit = 60): Track[] {
    const q = query.trim();
    if (!q) return [];
    const out: Track[] = [];
    for (const s of this.sections()) {
      for (const a of s.artists) {
        const artistHit = searchMatches(q, a.ar, a.en);
        const tracks = this.tracks(a);
        a.tracks.forEach((t, i) => {
          if (artistHit || searchMatches(q, t.t)) out.push(tracks[i]);
        });
        if (out.length >= limit) return out.slice(0, limit);
      }
    }
    return out;
  }
}
