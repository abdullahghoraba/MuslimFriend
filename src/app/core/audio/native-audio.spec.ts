import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import { NativeAudio, QuranAudioState } from '../../native/quran-audio';
import { AudioPlayerService, DOWNLOAD_RETRY } from './audio-player.service';
import { Track } from './track';
import { AudioCatalogService, FullReciter, Moshaf } from './audio-catalog.service';
import { RecitationService } from '../quran/recitation.service';
import { QuranService } from '../quran/quran.service';

const native = vi.hoisted(() => {
  const listeners: ((s: unknown) => void)[] = [];
  return {
    listeners,
    plugin: {
      play: vi.fn(async (_o: unknown) => {}),
      stop: vi.fn(async () => {}),
      toggle: vi.fn(async () => {}),
      next: vi.fn(async () => {}),
      previous: vi.fn(async () => {}),
      seek: vi.fn(async () => {}),
      setRepeat: vi.fn(async (_o: unknown) => {}),
      setSpeed: vi.fn(async () => {}),
      setSleep: vi.fn(async () => {}),
      addListener: vi.fn(async (_e: string, fn: (s: unknown) => void) => {
        listeners.push(fn);
        return { remove: async () => {} };
      }),
    },
  };
});
/** The app's data folder: downloaded suras, and how many more times each sura's download fails. */
const disk = vi.hoisted(() => ({ files: new Set<string>(), failures: new Map<number, number>(), onDownload: (_sura: number) => {} }));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' },
  Filesystem: {
    readdir: vi.fn(async ({ path }: { path: string }) => {
      if (path.startsWith('audio/')) return { files: [{ name: '002002.mp3' }] };
      const files = [...disk.files].filter((f) => f.startsWith(path + '/')).map((f) => ({ name: f.slice(path.length + 1) }));
      if (!files.length) throw new Error('none');
      return { files };
    }),
    getUri: vi.fn(async ({ path }: { path: string }) => ({ uri: 'file:///data/' + path })),
    stat: vi.fn(async ({ path }: { path: string }) => {
      if (!disk.files.has(path)) throw new Error('none');
      return {};
    }),
    addListener: vi.fn(async () => ({ remove: async () => {} })),
    downloadFile: vi.fn(async ({ url, path }: { url: string; path: string }) => {
      const sura = Number(/(\d{3})\.mp3$/.exec(url)![1]);
      disk.onDownload(sura);
      const left = disk.failures.get(sura) ?? 0;
      if (left > 0) {
        disk.failures.set(sura, left - 1);
        throw new Error('connection reset');
      }
      disk.files.add(path);
      return { path };
    }),
    rename: vi.fn(async ({ from, to }: { from: string; to: string }) => {
      disk.files.delete(from);
      disk.files.add(to);
    }),
    deleteFile: vi.fn(async ({ path }: { path: string }) => void disk.files.delete(path)),
    rmdir: vi.fn(async ({ path }: { path: string }) => {
      for (const f of [...disk.files]) if (f.startsWith(path + '/')) disk.files.delete(f);
    }),
  },
}));
vi.mock('@capacitor/preferences', () => ({
  Preferences: { get: vi.fn(async () => ({ value: null })), set: vi.fn(async () => {}) },
}));

const state = (s: Partial<QuranAudioState>): QuranAudioState => ({
  session: 'listen', index: 0, group: '', playing: true, buffering: false, ended: false, error: false,
  position: 0, duration: 0, sleepAt: 0, ...s,
});
const emit = (s: Partial<QuranAudioState>) => native.listeners.forEach((fn) => fn(state(s)));

/** Al-Fatiha (7 ayat) then al-Baqarah. */
const quran = {
  load: async () => {},
  ready: signal(true),
  sura: (n: number) => ({ name: 'S' + n, start: n === 1 ? 0 : 7, ayas: n === 1 ? 7 : 286 }),
  ayah: (r: { sura: number; aya: number }) => ({ index: (r.sura === 1 ? 0 : 7) + r.aya - 1 }),
  ayahAt: (i: number) => (i < 7 ? { sura: 1, aya: i + 1 } : { sura: 2, aya: i - 6 }),
};
const catalog = { suras: () => [1, 2, 3], reciterName: () => 'R', moshafName: () => 'M', radioName: () => 'Radio' };
const moshaf = { id: 7, server: 'https://server8.mp3quran.net/x/' } as Moshaf;
const reciter = { id: 1 } as FullReciter;

describe('native Quran player (Android)', () => {
  let nativePlatform: { mockRestore(): void };
  afterEach(() => nativePlatform.mockRestore());
  beforeEach(() => {
    native.listeners.length = 0;
    nativePlatform = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    disk.files = new Set(['listen/7/002.mp3']);
    disk.failures.clear();
    disk.onDownload = () => {};
    Object.values(native.plugin).forEach((f) => f.mockClear());
    TestBed.configureTestingModule({
      providers: [
        { provide: QuranService, useValue: quran },
        { provide: AudioCatalogService, useValue: catalog },
        { provide: NativeAudio, useValue: { enabled: true, player: native.plugin } },
      ],
    });
  });

  it('Listen queues the whole recording, downloaded suras from the phone, and follows it to the next sura', async () => {
    const player = TestBed.inject(AudioPlayerService);
    await player.playSura(reciter, moshaf, 2);
    expect(native.plugin.play).toHaveBeenCalledWith(expect.objectContaining({ session: 'listen', index: 1, repeat: 'off', live: false }));
    const items = (native.plugin.play.mock.calls[0][0] as { items: { url: string; group: string }[] }).items;
    expect(items.map((i) => i.url)).toEqual([
      'https://server8.mp3quran.net/x/001.mp3', 'file:///data/listen/7/002.mp3', 'https://server8.mp3quran.net/x/003.mp3',
    ]);
    emit({ group: '1', index: 0 }); // the previous queue, still on its way
    expect(player.now()).toMatchObject({ sura: 2 });
    emit({ group: '2', index: 1, position: 12, duration: 300 });
    expect(player.position()).toBe(12);
    emit({ group: '3', index: 2 });
    expect(player.now()).toMatchObject({ sura: 3 });
    emit({ index: -1 }); // stopped from the notification
    expect(player.now()).toBeNull();
    expect(native.plugin.stop).not.toHaveBeenCalled();
  });

  it('Listen stops when the queue ends, and ignores the mushaf\'s playback', async () => {
    const player = TestBed.inject(AudioPlayerService);
    await player.playSura(reciter, moshaf, 3);
    emit({ session: 'mushaf', index: -1 });
    expect(player.now()).not.toBeNull();
    emit({ group: '3', index: 2, ended: true, playing: false });
    expect(player.now()).toBeNull();
    expect(native.plugin.stop).toHaveBeenCalled();
  });

  it('the mushaf queues each ayah as many times as it repeats and highlights the one sounding', async () => {
    const recitation = TestBed.inject(RecitationService);
    await recitation.loadPrefs();
    recitation.prefs.update((p) => ({ ...p, repeatEach: 3 }));
    await recitation.play({ sura: 2, aya: 1 }, { sura: 2, aya: 3 });
    const call = native.plugin.play.mock.calls[0][0] as { items: { url: string; group: string }[]; index: number; repeat: string; session: string };
    expect(call).toMatchObject({ session: 'mushaf', index: 0, repeat: 'off' });
    expect(call.items.map((i) => i.group)).toEqual(['7', '7', '7', '8', '8', '8', '9', '9', '9']);
    expect(call.items[3].url).toMatch(/^file:\/\/\/data\/audio\/.+\/002002\.mp3$/);
    expect(call.items[0].url).toMatch(/^https:\/\/everyayah\.com\/data\/.+\/002001\.mp3$/);
    emit({ session: 'mushaf', group: '7', index: 0 });
    emit({ session: 'mushaf', group: '8', index: 3 });
    expect(recitation.current()).toEqual({ sura: 2, aya: 2 });
    recitation.setLoop(true);
    expect(native.plugin.setRepeat).toHaveBeenCalledWith({ repeat: 'all' });
    emit({ session: 'mushaf', index: -1 });
    expect(recitation.current()).toBeNull();
  });
});

describe('downloading a whole recording', () => {
  let nativePlatform: { mockRestore(): void };
  afterEach(() => {
    nativePlatform.mockRestore();
    vi.unstubAllGlobals();
  });
  beforeEach(() => {
    nativePlatform = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    disk.files = new Set(['listen/7/002.mp3']);
    disk.failures.clear();
    disk.onDownload = () => {};
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { headers: { 'content-length': '1000000' } })));
    TestBed.configureTestingModule({
      providers: [
        { provide: QuranService, useValue: quran },
        { provide: AudioCatalogService, useValue: catalog },
        { provide: NativeAudio, useValue: { enabled: true, player: native.plugin } },
      ],
    });
  });

  it('finds the suras not on the phone and their total size', async () => {
    const player = TestBed.inject(AudioPlayerService);
    expect(await player.missing(moshaf)).toEqual({ suras: [1, 3], bytes: 2_000_000 });
  });

  it('downloads them one after another, retrying a dropped one once', async () => {
    const player = TestBed.inject(AudioPlayerService);
    disk.failures.set(3, 1);
    const seen: (number | undefined)[] = [];
    disk.onDownload = () => seen.push(player.queue()?.done);
    expect(await player.downloadAll(moshaf)).toEqual({ downloaded: 2, failed: 0, stopped: null });
    expect(seen).toEqual([0, 1, 1]);
    expect(player.queue()).toBeNull();
    expect([1, 2, 3].every((s) => player.isDownloaded(moshaf, s))).toBe(true);
    expect([...disk.files].some((f) => f.endsWith('.part'))).toBe(false);
  });

  it('gives up after three suras fail in a row (offline or the phone is full), each tried a few times first', async () => {
    DOWNLOAD_RETRY.waitMs = 1;
    const player = TestBed.inject(AudioPlayerService);
    for (const s of [4, 5, 6, 7]) disk.failures.set(s, 9);
    expect(await player.downloadAll(moshaf, [4, 5, 6, 7])).toEqual({ downloaded: 0, failed: 3, stopped: 'failing' });
  });

  it('stops after the sura being saved when cancelled, and can delete everything', async () => {
    const player = TestBed.inject(AudioPlayerService);
    disk.onDownload = () => player.cancelDownloadAll();
    expect(await player.downloadAll(moshaf)).toEqual({ downloaded: 1, failed: 0, stopped: 'cancelled' });
    expect(player.isDownloaded(moshaf, 1)).toBe(true);
    expect(player.isDownloaded(moshaf, 3)).toBe(false);
    await player.deleteAll(moshaf);
    expect(player.downloaded()[moshaf.id]).toEqual([]);
  });
});

describe('lists of tracks (ibtihalat, anasheed, playlists)', () => {
  let nativePlatform: { mockRestore(): void };
  afterEach(() => nativePlatform.mockRestore());
  beforeEach(() => {
    native.listeners.length = 0;
    nativePlatform = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    disk.files = new Set();
    disk.failures.clear();
    disk.onDownload = () => {};
    Object.values(native.plugin).forEach((f) => f.mockClear());
    TestBed.configureTestingModule({
      providers: [
        { provide: QuranService, useValue: quran },
        { provide: AudioCatalogService, useValue: catalog },
        { provide: NativeAudio, useValue: { enabled: true, player: native.plugin } },
      ],
    });
  });

  const track = (n: number): Track => ({ id: 'ia:item/' + n, title: 'T' + n, artist: 'A', url: `https://archive.org/download/item/${String(n).padStart(3, '0')}.mp3` });
  const list = [1, 2, 3, 4, 5].map(track);
  const sent = () => native.plugin.play.mock.calls.at(-1)![0] as { items: { url: string; group: string; title: string }[]; index: number; repeat: string; position?: number };

  it('queues the list from the tapped track and follows the native player along it', async () => {
    const player = TestBed.inject(AudioPlayerService);
    await player.playTracks(list, 2);
    expect(sent()).toMatchObject({ index: 2, repeat: 'off' });
    expect(sent().items.map((i) => i.title)).toEqual(['T1', 'T2', 'T3', 'T4', 'T5']);
    expect(player.current()?.id).toBe('ia:item/3');
    emit({ group: sent().items[2].group, index: 2 });
    emit({ group: sent().items[3].group, index: 3 });
    expect(player.current()?.id).toBe('ia:item/4');
    expect(player.upNext().index).toBe(3);
  });

  it('shuffles the rest but keeps the current track playing where it is', async () => {
    const player = TestBed.inject(AudioPlayerService);
    await player.playTracks(list, 1);
    player.position.set(42);
    await player.toggleShuffle();
    expect(player.current()?.id).toBe('ia:item/2');
    const now = player.now() as { tracks: Track[]; index: number };
    expect(now.tracks[now.index].id).toBe('ia:item/2');
    expect(new Set(now.tracks.map((t) => t.id))).toEqual(new Set(list.map((t) => t.id)));
    expect(sent().position).toBe(42);
    await player.toggleShuffle();
    expect((player.now() as { tracks: Track[] }).tracks.map((t) => t.id)).toEqual(list.map((t) => t.id));
  });

  it('repeats off → all → one, wrapping at the end of the list only with «repeat all»', async () => {
    const player = TestBed.inject(AudioPlayerService);
    await player.playTracks(list, 4);
    expect(player.hasStep(1)).toBe(false);
    player.cycleRepeat();
    expect(player.repeat()).toBe('all');
    expect(native.plugin.setRepeat).toHaveBeenLastCalledWith({ repeat: 'all' });
    expect(player.hasStep(1)).toBe(true);
    player.cycleRepeat();
    expect(native.plugin.setRepeat).toHaveBeenLastCalledWith({ repeat: 'one' });
    player.cycleRepeat();
    expect(player.repeat()).toBe('off');
  });

  it('plays a track next or at the end of the queue', async () => {
    const player = TestBed.inject(AudioPlayerService);
    await player.playTracks(list.slice(0, 3), 0);
    await player.enqueue(track(9), true);
    await player.enqueue(track(8), false);
    expect(player.upNext().tracks.map((t) => t.title)).toEqual(['T1', 'T9', 'T2', 'T3', 'T8']);
  });

  it('downloads a track to the phone, then plays it from there', async () => {
    const player = TestBed.inject(AudioPlayerService);
    expect(await player.downloadTrack(list[0])).toBe(true);
    expect(player.isSaved(list[0])).toBe(true);
    expect([...disk.files].every((f) => f.startsWith('library/') && f.endsWith('.mp3') && !f.endsWith('.part'))).toBe(true);
    await player.playTracks(list, 0);
    expect(sent().items[0].url).toMatch(/^file:\/\/\/data\/library\/[0-9a-f]{16}\.mp3$/);
    expect(sent().items[1].url).toBe(list[1].url);
    await player.deleteTrack(list[0]);
    expect(player.isSaved(list[0])).toBe(false);
    expect(disk.files.size).toBe(0);
  });
});
