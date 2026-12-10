import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { Preferences } from '@capacitor/preferences';
import { AudioPlayerService } from './audio-player.service';
import { Track } from './track';

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
  /** Epoch ms. */
  created: number;
  updated: number;
}

const PLAYLISTS_KEY = 'audioPlaylists';
const LIKED_KEY = 'audioLiked';
const RECENT_KEY = 'audioRecent';
/** Recently played keeps this many tracks. */
export const RECENT_MAX = 50;

/**
 * The user's own audio library, on the phone only: liked tracks, playlists (any sura, ibtihal or nasheed, in the
 * user's order) and what was played lately.
 */
@Injectable({ providedIn: 'root' })
export class PlaylistsService {
  private readonly player = inject(AudioPlayerService);
  readonly playlists = signal<Playlist[]>([]);
  /** Newest first. */
  readonly liked = signal<Track[]>([]);
  /** Newest first. */
  readonly recent = signal<Track[]>([]);
  private loading?: Promise<void>;
  private lastRecorded?: string;

  constructor() {
    // Remembers each track as it starts (radio included), whichever page started it.
    effect(() => {
      const t = this.player.current();
      if (!t || t.id === this.lastRecorded) return;
      this.lastRecorded = t.id;
      untracked(() => void this.addRecent(t));
    });
  }

  load(): Promise<void> {
    this.loading ??= (async () => {
      const read = async <T>(key: string, fallback: T): Promise<T> => {
        try {
          const { value } = await Preferences.get({ key });
          return value ? (JSON.parse(value) as T) : fallback;
        } catch {
          return fallback;
        }
      };
      this.playlists.set(await read<Playlist[]>(PLAYLISTS_KEY, []));
      this.liked.set(await read<Track[]>(LIKED_KEY, []));
      this.recent.set(await read<Track[]>(RECENT_KEY, []));
    })();
    return this.loading;
  }

  playlist(id: string): Playlist | undefined {
    return this.playlists().find((p) => p.id === id);
  }

  // ---- Likes ----------------------------------------------------------------------------------

  isLiked(id: string): boolean {
    return this.liked().some((t) => t.id === id);
  }

  async toggleLike(track: Track): Promise<boolean> {
    await this.load();
    const liked = !this.isLiked(track.id);
    this.liked.update((l) => (liked ? [track, ...l] : l.filter((t) => t.id !== track.id)));
    await this.save(LIKED_KEY, this.liked());
    return liked;
  }

  // ---- Playlists ------------------------------------------------------------------------------

  async create(name: string, tracks: Track[] = []): Promise<Playlist> {
    await this.load();
    const now = Date.now();
    const p: Playlist = { id: 'p' + now.toString(36) + Math.floor(Math.random() * 1e4).toString(36), name: name.trim(), tracks, created: now, updated: now };
    this.playlists.update((list) => [p, ...list]);
    await this.savePlaylists();
    return p;
  }

  async rename(id: string, name: string): Promise<void> {
    await this.edit(id, (p) => ({ ...p, name: name.trim() }));
  }

  async remove(id: string): Promise<void> {
    await this.load();
    this.playlists.update((list) => list.filter((p) => p.id !== id));
    await this.savePlaylists();
  }

  /** Adds the tracks not in the playlist yet; returns how many were added. */
  async add(id: string, tracks: Track[]): Promise<number> {
    let added = 0;
    await this.edit(id, (p) => {
      const have = new Set(p.tracks.map((t) => t.id));
      const fresh = tracks.filter((t) => !have.has(t.id) && have.add(t.id));
      added = fresh.length;
      return { ...p, tracks: [...p.tracks, ...fresh] };
    });
    return added;
  }

  async removeAt(id: string, index: number): Promise<void> {
    await this.edit(id, (p) => ({ ...p, tracks: p.tracks.filter((_, i) => i !== index) }));
  }

  async move(id: string, from: number, to: number): Promise<void> {
    await this.edit(id, (p) => {
      const tracks = [...p.tracks];
      if (from < 0 || from >= tracks.length || to < 0 || to >= tracks.length) return p;
      const [t] = tracks.splice(from, 1);
      tracks.splice(to, 0, t);
      return { ...p, tracks };
    });
  }

  // ---- Recently played ------------------------------------------------------------------------

  private async addRecent(track: Track): Promise<void> {
    await this.load();
    this.recent.update((r) => [track, ...r.filter((t) => t.id !== track.id)].slice(0, RECENT_MAX));
    await this.save(RECENT_KEY, this.recent());
  }

  async clearRecent(): Promise<void> {
    this.recent.set([]);
    await this.save(RECENT_KEY, []);
  }

  private async edit(id: string, change: (p: Playlist) => Playlist): Promise<void> {
    await this.load();
    this.playlists.update((list) => list.map((p) => (p.id === id ? { ...change(p), updated: Date.now() } : p)));
    await this.savePlaylists();
  }

  private savePlaylists(): Promise<void> {
    return this.save(PLAYLISTS_KEY, this.playlists());
  }

  private async save(key: string, value: unknown): Promise<void> {
    await Preferences.set({ key, value: JSON.stringify(value) });
  }
}
