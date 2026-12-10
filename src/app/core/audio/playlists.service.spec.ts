import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { AudioPlayerService } from './audio-player.service';
import { PlaylistsService, RECENT_MAX } from './playlists.service';
import { Track } from './track';

const store = vi.hoisted(() => new Map<string, string>());
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: vi.fn(async ({ key }: { key: string }) => ({ value: store.get(key) ?? null })),
    set: vi.fn(async ({ key, value }: { key: string; value: string }) => void store.set(key, value)),
  },
}));

const track = (n: number): Track => ({ id: 'ia:x/' + n, title: 'T' + n, artist: 'A', url: 'https://archive.org/download/x/' + n + '.mp3' });

describe('playlists, likes and recently played', () => {
  const current = signal<Track | null>(null);
  beforeEach(() => {
    store.clear();
    current.set(null);
    TestBed.configureTestingModule({ providers: [{ provide: AudioPlayerService, useValue: { current } }] });
  });

  it('makes a playlist, adds tracks once each, reorders, removes and renames', async () => {
    const lists = TestBed.inject(PlaylistsService);
    const p = await lists.create('  فجر  ', [track(1)]);
    expect(p.name).toBe('فجر');
    expect(await lists.add(p.id, [track(1), track(2), track(3), track(2)])).toBe(2);
    await lists.move(p.id, 2, 0);
    expect(lists.playlist(p.id)!.tracks.map((t) => t.title)).toEqual(['T3', 'T1', 'T2']);
    await lists.removeAt(p.id, 1);
    await lists.rename(p.id, 'ليل');
    expect(lists.playlist(p.id)).toMatchObject({ name: 'ليل', tracks: [{ title: 'T3' }, { title: 'T2' }] });
    expect(JSON.parse(store.get('audioPlaylists')!)[0].tracks).toHaveLength(2);
    await lists.remove(p.id);
    expect(lists.playlists()).toEqual([]);
  });

  it('likes and unlikes, newest first, and keeps them on the phone', async () => {
    const lists = TestBed.inject(PlaylistsService);
    expect(await lists.toggleLike(track(1))).toBe(true);
    await lists.toggleLike(track(2));
    expect(lists.liked().map((t) => t.id)).toEqual(['ia:x/2', 'ia:x/1']);
    expect(await lists.toggleLike(track(1))).toBe(false);
    expect(lists.isLiked('ia:x/1')).toBe(false);
    expect(JSON.parse(store.get('audioLiked')!)).toHaveLength(1);
  });

  it('remembers what played, newest first, without repeats and up to a limit', async () => {
    const lists = TestBed.inject(PlaylistsService);
    await lists.load();
    for (const n of [1, 2, 1]) {
      current.set(track(n));
      TestBed.tick();
      await new Promise((r) => setTimeout(r));
    }
    expect(lists.recent().map((t) => t.id)).toEqual(['ia:x/1', 'ia:x/2']);
    for (let n = 3; n < RECENT_MAX + 10; n++) {
      current.set(track(n));
      TestBed.tick();
      await new Promise((r) => setTimeout(r));
    }
    expect(lists.recent()).toHaveLength(RECENT_MAX);
  });
});
