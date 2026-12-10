import { Injectable, computed, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Preferences } from '@capacitor/preferences';
import { AudioCatalogService, FullReciter, Moshaf, Radio } from './audio-catalog.service';
import { AudioFocusService } from './audio-focus.service';
import { QuranService } from '../quran/quran.service';
import { NativeAudio, QuranAudioItem, QuranAudioState } from '../../native/quran-audio';
import { retry } from '../util/net';
import { downloadFile } from '../util/files';
import { RepeatMode, Track, shuffled, suraOfTrack, trackKey } from './track';

/** A sura file's attempts, and the wait before the second (doubled after); an object so tests can shorten the wait. */
export const DOWNLOAD_RETRY = { tries: 3, waitMs: 1500 };

export type NowPlaying =
  | { kind: 'sura'; reciter: FullReciter; moshaf: Moshaf; sura: number }
  | { kind: 'radio'; radio: Radio }
  /** A list of tracks (an artist's ibtihalat, a playlist, liked tracks...) in play order; [original] is the order before shuffling. */
  | { kind: 'tracks'; tracks: Track[]; index: number; original: Track[]; from?: string };

/** How a whole-recording download ended: null when every sura was tried. */
export interface DownloadAllResult {
  downloaded: number;
  failed: number;
  stopped: 'cancelled' | 'failing' | 'busy' | null;
}

interface Favorites {
  reciters: number[];
  radios: number[];
}

const FAV_KEY = 'listenFavorites';
const SAVED_KEY = 'libraryDownloads';
const TRACK_DIR = 'library';
const trackPath = (id: string) => `${TRACK_DIR}/${trackKey(id)}.mp3`;
export const SPEEDS = [0.75, 1, 1.25, 1.5];
const LAST_KEY = 'listenLast';
const suraFile = (sura: number) => `${String(sura).padStart(3, '0')}.mp3`;
const folder = (m: Moshaf) => `listen/${m.id}`;
/** Recordings (moshaf ids) taken out of the catalogue: Mishary Alafasy's and Abdurrahman As-Sudais'. Suras downloaded from them are deleted. */
const REMOVED_MOSHAF = [123, 124, 54];

/**
 * Plays whole suras by any reciter of the catalogue (next sura follows on its own) and live Quran radios.
 * Streams over https only when the user presses play; suras the user downloaded play offline.
 * On Android the native player plays the whole recording as a queue, so it goes on with the screen off.
 */
@Injectable({ providedIn: 'root' })
export class AudioPlayerService {
  private readonly catalog = inject(AudioCatalogService);
  private readonly focus = inject(AudioFocusService);
  private readonly quran = inject(QuranService);
  private audio?: HTMLAudioElement;
  private token = 0;
  private sleepTimer?: ReturnType<typeof setTimeout>;

  readonly now = signal<NowPlaying | null>(null);
  readonly playing = signal(false);
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly position = signal(0);
  readonly duration = signal(0);
  /** Off, the whole list (or recording) again, or the same track again. */
  readonly repeat = signal<RepeatMode>('off');
  /** Lists of tracks play in random order. */
  readonly shuffle = signal(false);
  readonly speed = signal(1);
  /** When the sleep timer stops playback (epoch ms), or null. */
  readonly sleepAt = signal<number | null>(null);
  readonly favorites = signal<Favorites>({ reciters: [], radios: [] });
  /** Sura download in progress: moshaf id, sura, fraction done. */
  readonly download = signal<{ moshaf: number; sura: number; progress: number } | null>(null);
  /** Downloaded suras by moshaf id. */
  readonly downloaded = signal<Record<number, number[]>>({});
  /** Whole-recording download in progress: moshaf id, suras done of total, failures so far. */
  readonly queue = signal<{ moshaf: number; done: number; total: number; failed: number } | null>(null);
  private stopQueue = false;
  readonly canDownload = Capacitor.isNativePlatform();
  /** Tracks (not suras) saved on the phone, by id: kept whole so the Downloads list shows them offline. */
  readonly savedTracks = signal<Record<string, Track>>({});
  /** Track download in progress. */
  readonly trackDownload = signal<{ id: string; progress: number } | null>(null);
  /** Several tracks downloading one after another ("download all" of an artist or playlist). */
  readonly trackQueue = signal<{ key: string; done: number; total: number; failed: number } | null>(null);
  private stopTrackQueue = false;
  /** The native queue last sent, so a tap in the queue or a shuffle can resend it. */
  private nativeItems: QuranAudioItem[] = [];

  /** What plays now, as a track (the radio too), for the mini player, the full player and «recently played». */
  readonly current = computed<Track | null>(() => {
    const now = this.now();
    if (!now) return null;
    if (now.kind === 'tracks') return now.tracks[now.index] ?? null;
    if (now.kind === 'radio') return this.radioTrack(now.radio);
    return this.suraTrack(now.reciter, now.moshaf, now.sura);
  });

  /** The queue the full player shows, and where in it playback is. */
  readonly upNext = computed<{ tracks: Track[]; index: number }>(() => {
    const now = this.now();
    if (!now || now.kind === 'radio') return { tracks: [], index: -1 };
    if (now.kind === 'tracks') return { tracks: now.tracks, index: now.index };
    const suras = this.catalog.suras(now.moshaf);
    return { tracks: suras.map((s) => this.suraTrack(now.reciter, now.moshaf, s)), index: suras.indexOf(now.sura) };
  });
  private loaded = false;
  private readonly native = inject(NativeAudio).enabled;
  private readonly nativePlayer = inject(NativeAudio).player;
  /** The item just asked for: older native states still on their way are ignored until it plays. */
  private pendingGroup?: string;

  constructor() {
    if (this.native) void this.nativePlayer.addListener('state', (s) => this.onNative(s));
  }

  async init(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    if (this.canDownload) {
      for (const id of REMOVED_MOSHAF) void Filesystem.rmdir({ path: `listen/${id}`, directory: Directory.Data, recursive: true }).catch(() => {});
    }
    try {
      const { value } = await Preferences.get({ key: SAVED_KEY });
      if (value) this.savedTracks.set(JSON.parse(value));
    } catch {
      /* none yet */
    }
    try {
      const { value } = await Preferences.get({ key: FAV_KEY });
      if (value) this.favorites.set({ reciters: [], radios: [], ...JSON.parse(value) });
    } catch {
      /* none yet */
    }
  }

  /** The last reciter and recording the user listened to, to open the list where they left it. */
  async last(): Promise<{ reciter: number; moshaf: number; sura: number } | null> {
    const { value } = await Preferences.get({ key: LAST_KEY });
    try {
      return value ? JSON.parse(value) : null;
    } catch {
      return null;
    }
  }

  async playSura(reciter: FullReciter, moshaf: Moshaf, sura: number): Promise<void> {
    this.now.set({ kind: 'sura', reciter, moshaf, sura });
    this.saveLast(reciter, moshaf, sura);
    if (this.native) {
      const items = await this.suraItems(reciter, moshaf);
      await this.startNative(items, Math.max(0, items.findIndex((i) => i.group === String(sura))), false);
    } else {
      await this.start(await this.suraSource(moshaf, sura));
    }
  }

  async playRadio(radio: Radio): Promise<void> {
    this.now.set({ kind: 'radio', radio });
    if (this.native) {
      const item = { url: radio.url, title: this.catalog.radioName(radio), album: 'الأُنس بالله', group: 'radio:' + radio.id };
      await this.startNative([item], 0, true);
    } else {
      await this.start(radio.url);
    }
  }

  /**
   * Plays [tracks] from [index] on: the next one follows on its own. With shuffle on, the rest play in random order
   * ([shuffle] true turns it on and starts from a random track).
   */
  async playTracks(tracks: Track[], index = 0, options: { shuffle?: boolean; from?: string } = {}): Promise<void> {
    if (!tracks.length) return;
    if (options.shuffle) this.shuffle.set(true);
    const start = options.shuffle ? Math.floor(Math.random() * tracks.length) : Math.min(Math.max(0, index), tracks.length - 1);
    const order = this.shuffle() ? shuffled(tracks, start) : tracks;
    const at = this.shuffle() ? 0 : start;
    this.now.set({ kind: 'tracks', tracks: order, index: at, original: tracks, from: options.from });
    if (this.native) {
      await this.startNative(await this.trackItems(order), at, false);
    } else {
      await this.start(await this.trackSource(order[at]));
    }
  }

  /** Jumps to the [index]th item of the queue the full player shows. */
  async playAt(index: number): Promise<void> {
    const now = this.now();
    if (!now || now.kind === 'radio') return;
    if (now.kind === 'sura') {
      const sura = this.catalog.suras(now.moshaf)[index];
      if (sura) await this.playSura(now.reciter, now.moshaf, sura);
      return;
    }
    if (!now.tracks[index]) return;
    this.now.set({ ...now, index });
    if (this.native) await this.startNative(this.nativeItems.length === now.tracks.length ? this.nativeItems : await this.trackItems(now.tracks), index, false);
    else await this.start(await this.trackSource(now.tracks[index]));
  }

  /** Shuffle on or off: the tracks after the current one are reordered (or put back in order); playback goes on. */
  async toggleShuffle(): Promise<void> {
    const on = !this.shuffle();
    this.shuffle.set(on);
    const now = this.now();
    if (now?.kind !== 'tracks') return;
    const current = now.tracks[now.index];
    const tracks = on ? shuffled(now.original, now.original.indexOf(current)) : now.original;
    const index = Math.max(0, tracks.indexOf(current));
    this.now.set({ ...now, tracks, index });
    if (this.native) {
      const position = this.position();
      await this.startNative(await this.trackItems(tracks), index, false, position);
    }
  }

  /** Puts [track] right after the current one ([next]) or at the end of the list; plays it if nothing is playing. */
  async enqueue(track: Track, next: boolean): Promise<void> {
    const now = this.now();
    if (now?.kind !== 'tracks') {
      await this.playTracks([track]);
      return;
    }
    const at = next ? now.index + 1 : now.tracks.length;
    const tracks = [...now.tracks.slice(0, at), track, ...now.tracks.slice(at)];
    const original = [...now.original, track];
    this.now.set({ ...now, tracks, original });
    if (this.native) await this.startNative(await this.trackItems(tracks), now.index, false, this.position());
  }

  /** Off → the whole list → the same track → off. */
  cycleRepeat(): void {
    this.setRepeat(({ off: 'all', all: 'one', one: 'off' } as const)[this.repeat()]);
  }

  setRepeat(mode: RepeatMode): void {
    this.repeat.set(mode);
    const now = this.now();
    if (this.native && now && now.kind !== 'radio') void this.nativePlayer.setRepeat({ repeat: mode });
  }

  setSpeed(speed: number): void {
    this.speed.set(speed);
    if (this.native) void this.nativePlayer.setSpeed({ speed });
    else if (this.audio) this.audio.playbackRate = speed;
  }

  toggle(): void {
    if (this.native) {
      if (!this.now()) return;
      if (!this.playing()) this.focus.claim('listen', () => this.stop());
      void this.nativePlayer.toggle();
      return;
    }
    const audio = this.audio;
    if (!audio) return;
    if (audio.paused) {
      // A live stream resumes at the live point, not where it was paused.
      if (this.now()?.kind === 'radio') {
        void this.restart();
        return;
      }
      this.focus.claim('listen', () => this.stop());
      void audio.play().catch(() => this.fail());
    } else {
      audio.pause();
    }
  }

  stop(): void {
    if (this.native) {
      if (this.now()) void this.nativePlayer.stop();
      this.reset();
      return;
    }
    this.token++;
    this.release();
    this.reset();
    this.setSleep(0);
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none';
  }

  private reset(): void {
    this.pendingGroup = undefined;
    this.now.set(null);
    this.playing.set(false);
    this.loading.set(false);
    this.position.set(0);
    this.duration.set(0);
    this.sleepAt.set(null);
  }

  /** Next (+1) or previous (-1) sura of the same recording, or track of the list. */
  step(delta: 1 | -1): void {
    const now = this.now();
    if (now?.kind === 'tracks') {
      const i = this.stepIndex(now.index, now.tracks.length, delta);
      if (i < 0) return;
      if (this.native) {
        this.now.set({ ...now, index: i });
        this.pendingGroup = this.nativeItems[i]?.group;
        // At the end of the list with «repeat all», the native queue wraps around by itself.
        void (delta > 0 ? this.nativePlayer.next() : this.nativePlayer.previous());
      } else {
        void this.playAt(i);
      }
      return;
    }
    if (now?.kind !== 'sura') return;
    const list = this.catalog.suras(now.moshaf);
    const i = list.indexOf(now.sura) + delta;
    if (i < 0 || i >= list.length) return;
    if (this.native) {
      // The queue already holds the whole recording.
      this.now.set({ ...now, sura: list[i] });
      this.pendingGroup = String(list[i]);
      this.saveLast(now.reciter, now.moshaf, list[i]);
      void (delta > 0 ? this.nativePlayer.next() : this.nativePlayer.previous());
    } else {
      void this.playSura(now.reciter, now.moshaf, list[i]);
    }
  }

  hasStep(delta: 1 | -1): boolean {
    const now = this.now();
    if (now?.kind === 'tracks') return this.stepIndex(now.index, now.tracks.length, delta) >= 0;
    if (now?.kind !== 'sura') return false;
    const list = this.catalog.suras(now.moshaf);
    const i = list.indexOf(now.sura) + delta;
    return i >= 0 && i < list.length;
  }

  /** The index [delta] away in a list of [length], wrapping around with «repeat all»; -1 when there is none. */
  private stepIndex(index: number, length: number, delta: 1 | -1): number {
    const i = index + delta;
    if (i >= 0 && i < length) return i;
    return this.repeat() === 'all' && length > 1 ? (i + length) % length : -1;
  }

  seek(seconds: number): void {
    if (!Number.isFinite(seconds)) return;
    if (this.native) void this.nativePlayer.seek({ position: seconds });
    else if (this.audio) this.audio.currentTime = seconds;
  }

  /** Stops playback after [minutes] (0 cancels). */
  setSleep(minutes: number): void {
    if (this.native) {
      // Natively, so it stops on time even with the screen off.
      this.sleepAt.set(minutes > 0 ? Date.now() + minutes * 60_000 : null);
      void this.nativePlayer.setSleep({ minutes });
      return;
    }
    clearTimeout(this.sleepTimer);
    this.sleepTimer = undefined;
    this.sleepAt.set(minutes > 0 ? Date.now() + minutes * 60_000 : null);
    if (minutes > 0) this.sleepTimer = setTimeout(() => this.stop(), minutes * 60_000);
  }

  isFavorite(kind: 'reciters' | 'radios', id: number): boolean {
    return this.favorites()[kind].includes(id);
  }

  async toggleFavorite(kind: 'reciters' | 'radios', id: number): Promise<void> {
    const fav = this.favorites();
    const list = fav[kind].includes(id) ? fav[kind].filter((x) => x !== id) : [...fav[kind], id];
    this.favorites.set({ ...fav, [kind]: list });
    await Preferences.set({ key: FAV_KEY, value: JSON.stringify(this.favorites()) });
  }

  // ---- Downloads (native only) ------------------------------------------------------------------

  async refreshDownloaded(m: Moshaf): Promise<void> {
    if (!this.canDownload) return;
    let suras: number[] = [];
    try {
      const { files } = await Filesystem.readdir({ path: folder(m), directory: Directory.Data });
      suras = files.map((f) => f.name).filter((n) => /^\d{3}\.mp3$/.test(n)).map((n) => Number(n.slice(0, 3)));
    } catch {
      /* nothing downloaded */
    }
    this.downloaded.update((d) => ({ ...d, [m.id]: suras }));
  }

  isDownloaded(m: Moshaf, sura: number): boolean {
    return this.downloaded()[m.id]?.includes(sura) ?? false;
  }

  /** Single suras asked for while one is downloading wait their turn (before, a second tap said «تعذّر التنزيل»). */
  private single: Promise<unknown> = Promise.resolve();

  async downloadSura(m: Moshaf, sura: number): Promise<boolean> {
    if (!this.canDownload || this.queue()) return false;
    const run = this.single.then(() => (this.isDownloaded(m, sura) ? true : this.fetchSura(m, sura)));
    this.single = run.catch(() => undefined);
    return run;
  }

  /** The suras of [m] not on the phone yet, and their total size in bytes (0 when the server would not say). */
  async missing(m: Moshaf): Promise<{ suras: number[]; bytes: number }> {
    await this.refreshDownloaded(m);
    const suras = this.catalog.suras(m).filter((s) => !this.isDownloaded(m, s));
    const sizes: number[] = [];
    // Only the headers: a few requests at a time.
    for (let i = 0; i < suras.length; i += 8) {
      sizes.push(...(await Promise.all(suras.slice(i, i + 8).map((s) =>
        fetch(m.server + suraFile(s), { method: 'HEAD' }).then((r) => Number(r.headers.get('content-length')) || 0, () => 0)))));
    }
    return { suras, bytes: sizes.reduce((a, b) => a + b, 0) };
  }

  /**
   * Downloads every sura of [m] not on the phone yet, one after another, each retried once. Stops after the
   * current sura when cancelled, or after 3 failures in a row (offline, or the phone is full).
   */
  async downloadAll(m: Moshaf, suras?: number[]): Promise<DownloadAllResult> {
    if (!this.canDownload || this.download() || this.queue()) return { downloaded: 0, failed: 0, stopped: 'busy' };
    const todo = suras ?? (await this.missing(m)).suras;
    this.stopQueue = false;
    let downloaded = 0, failed = 0, inARow = 0;
    this.queue.set({ moshaf: m.id, done: 0, total: todo.length, failed: 0 });
    try {
      for (const [i, sura] of todo.entries()) {
        if (this.stopQueue) return { downloaded, failed, stopped: 'cancelled' };
        const ok = (await this.fetchSura(m, sura)) || (!this.stopQueue && (await this.fetchSura(m, sura)));
        if (ok) {
          downloaded++;
          inARow = 0;
        } else {
          failed++;
          if (++inARow >= 3) return { downloaded, failed, stopped: 'failing' };
        }
        this.queue.set({ moshaf: m.id, done: i + 1, total: todo.length, failed });
      }
      return { downloaded, failed, stopped: null };
    } finally {
      this.queue.set(null);
      await this.refreshDownloaded(m);
    }
  }

  /** Stops the whole-recording download once the sura being saved is done. */
  cancelDownloadAll(): void {
    this.stopQueue = true;
  }

  /** Removes every downloaded sura of [m]. */
  async deleteAll(m: Moshaf): Promise<void> {
    await Filesystem.rmdir({ path: folder(m), directory: Directory.Data, recursive: true }).catch(() => {});
    await this.refreshDownloaded(m);
  }

  private async fetchSura(m: Moshaf, sura: number): Promise<boolean> {
    this.download.set({ moshaf: m.id, sura, progress: 0 });
    const url = m.server + suraFile(sura);
    const partial = `${folder(m)}/${suraFile(sura)}.part`;
    const listener = await Filesystem.addListener('progress', (p) => {
      if (p.url === url && p.contentLength > 0) this.download.set({ moshaf: m.id, sura, progress: p.bytes / p.contentLength });
    });
    try {
      // Tried again on a dropped connection (a sura is several megabytes: a weak signal often cuts one off).
      await retry(() => downloadFile({ url, path: partial, directory: Directory.Data, recursive: true, progress: true }), DOWNLOAD_RETRY.tries, DOWNLOAD_RETRY.waitMs);
      // Renamed only once complete, so a cut-off download is never played as a whole sura.
      await Filesystem.rename({ from: partial, to: `${folder(m)}/${suraFile(sura)}`, directory: Directory.Data });
      this.downloaded.update((d) => ({ ...d, [m.id]: [...new Set([...(d[m.id] ?? []), sura])] }));
      return true;
    } catch {
      await Filesystem.deleteFile({ path: partial, directory: Directory.Data }).catch(() => {});
      return false;
    } finally {
      await listener.remove();
      this.download.set(null);
    }
  }

  async deleteSura(m: Moshaf, sura: number): Promise<void> {
    await Filesystem.deleteFile({ path: `${folder(m)}/${suraFile(sura)}`, directory: Directory.Data }).catch(() => {});
    await this.refreshDownloaded(m);
  }

  // ---- Track downloads (ibtihalat, anasheed, playlist items) -------------------------------------

  /** Whether [t] plays from the phone: a saved track, or a downloaded sura. */
  isSaved(t: Track): boolean {
    const sura = suraOfTrack(t.id);
    if (sura) return this.downloaded()[sura.moshaf]?.includes(sura.sura) ?? false;
    return !!this.savedTracks()[t.id];
  }

  /** The download's progress (0..1) while [t] downloads, else null. */
  progressOf(t: Track): number | null {
    const d = this.trackDownload();
    if (d?.id === t.id) return d.progress;
    const sura = suraOfTrack(t.id);
    const s = this.download();
    return sura && s && s.moshaf === sura.moshaf && s.sura === sura.sura ? s.progress : null;
  }

  /** Reads which suras of the recordings in [tracks] are on the phone, for their download marks. */
  async refreshSaved(tracks: Track[]): Promise<void> {
    const ids = new Set(tracks.map((t) => suraOfTrack(t.id)?.moshaf).filter((m): m is number => !!m));
    if (!ids.size) return;
    await this.catalog.load().catch(() => {});
    for (const id of ids) {
      const m = this.findMoshaf(id);
      if (m) await this.refreshDownloaded(m);
    }
  }

  /** Saves [t] on the phone (a sura goes with its recording's downloads); waits for a download already running. */
  async downloadTrack(t: Track): Promise<boolean> {
    if (!this.canDownload || t.live) return false;
    const sura = suraOfTrack(t.id);
    if (sura) {
      await this.catalog.load().catch(() => {});
      const m = this.findMoshaf(sura.moshaf);
      return m ? this.downloadSura(m, sura.sura) : false;
    }
    const run = this.single.then(() => (this.isSaved(t) ? true : this.fetchTrack(t)));
    this.single = run.catch(() => undefined);
    return run;
  }

  /** Downloads the tracks not on the phone yet one after another; stops on cancel or after 3 failures in a row. */
  async downloadTracks(key: string, tracks: Track[]): Promise<DownloadAllResult> {
    if (!this.canDownload || this.trackQueue() || this.queue()) return { downloaded: 0, failed: 0, stopped: 'busy' };
    await this.refreshSaved(tracks);
    const todo = tracks.filter((t) => !t.live && !this.isSaved(t));
    this.stopTrackQueue = false;
    let downloaded = 0, failed = 0, inARow = 0;
    this.trackQueue.set({ key, done: 0, total: todo.length, failed: 0 });
    try {
      for (const [i, t] of todo.entries()) {
        if (this.stopTrackQueue) return { downloaded, failed, stopped: 'cancelled' };
        if (await this.downloadTrack(t)) {
          downloaded++;
          inARow = 0;
        } else {
          failed++;
          if (++inARow >= 3) return { downloaded, failed, stopped: 'failing' };
        }
        this.trackQueue.set({ key, done: i + 1, total: todo.length, failed });
      }
      return { downloaded, failed, stopped: null };
    } finally {
      this.trackQueue.set(null);
    }
  }

  cancelTrackDownloads(): void {
    this.stopTrackQueue = true;
  }

  async deleteTrack(t: Track): Promise<void> {
    const sura = suraOfTrack(t.id);
    if (sura) {
      const m = this.findMoshaf(sura.moshaf);
      if (m) await this.deleteSura(m, sura.sura);
      return;
    }
    await Filesystem.deleteFile({ path: trackPath(t.id), directory: Directory.Data }).catch(() => {});
    const rest = { ...this.savedTracks() };
    delete rest[t.id];
    this.savedTracks.set(rest);
    await Preferences.set({ key: SAVED_KEY, value: JSON.stringify(rest) });
  }

  private async fetchTrack(t: Track): Promise<boolean> {
    this.trackDownload.set({ id: t.id, progress: 0 });
    const path = trackPath(t.id);
    const partial = path + '.part';
    const listener = await Filesystem.addListener('progress', (p) => {
      if (p.url === t.url && p.contentLength > 0) this.trackDownload.set({ id: t.id, progress: p.bytes / p.contentLength });
    });
    try {
      await retry(() => downloadFile({ url: t.url, path: partial, directory: Directory.Data, recursive: true, progress: true }), DOWNLOAD_RETRY.tries, DOWNLOAD_RETRY.waitMs);
      await Filesystem.rename({ from: partial, to: path, directory: Directory.Data });
      this.savedTracks.update((saved) => ({ ...saved, [t.id]: t }));
      await Preferences.set({ key: SAVED_KEY, value: JSON.stringify(this.savedTracks()) });
      return true;
    } catch {
      await Filesystem.deleteFile({ path: partial, directory: Directory.Data }).catch(() => {});
      return false;
    } finally {
      await listener.remove();
      this.trackDownload.set(null);
    }
  }

  private findMoshaf(id: number): Moshaf | undefined {
    for (const r of this.catalog.reciters()) {
      const m = r.moshaf.find((x) => x.id === id);
      if (m) return m;
    }
    return undefined;
  }

  // ---- Playback --------------------------------------------------------------------------------

  /** A sura of a recording as a track (for playlists, likes and the queue). */
  suraTrack(reciter: FullReciter, moshaf: Moshaf, sura: number): Track {
    return {
      id: `sura:${moshaf.id}:${sura}`,
      title: this.quran.ready() ? this.quran.sura(sura).name : String(sura),
      artist: this.catalog.reciterName(reciter),
      album: this.catalog.moshafName(moshaf),
      url: moshaf.server + suraFile(sura),
      art: 'reciter:' + reciter.id,
    };
  }

  radioTrack(radio: Radio): Track {
    return { id: 'radio:' + radio.id, title: this.catalog.radioName(radio), artist: 'mp3quran.net', url: radio.url, art: 'radio', live: true };
  }

  /** Where [t] plays from: the phone when saved, else its https address. */
  private async trackSource(t: Track): Promise<string> {
    const local = await this.localUri(t);
    return local ? Capacitor.convertFileSrc(local) : t.url;
  }

  private async localUri(t: Track): Promise<string | null> {
    if (!this.canDownload || t.live) return null;
    const sura = suraOfTrack(t.id);
    const path = sura ? `listen/${sura.moshaf}/${suraFile(sura.sura)}` : this.savedTracks()[t.id] ? trackPath(t.id) : null;
    if (!path) return null;
    try {
      await Filesystem.stat({ path, directory: Directory.Data });
      return (await Filesystem.getUri({ path, directory: Directory.Data })).uri;
    } catch {
      return null;
    }
  }

  /** The native queue: saved tracks from the phone, the others streamed. */
  private async trackItems(tracks: Track[]): Promise<QuranAudioItem[]> {
    const uris = await Promise.all(tracks.map((t) => (this.isSaved(t) ? this.localUri(t) : Promise.resolve(null))));
    return tracks.map((t, i) => ({ url: uris[i] ?? t.url, title: t.title, artist: t.artist, album: t.album ?? 'الأُنس بالله', group: `${i}|${t.id}` }));
  }

  private saveLast(reciter: FullReciter, moshaf: Moshaf, sura: number): void {
    void Preferences.set({ key: LAST_KEY, value: JSON.stringify({ reciter: reciter.id, moshaf: moshaf.id, sura }) });
  }

  /** Every sura of the recording, downloaded ones from the phone. */
  private async suraItems(reciter: FullReciter, m: Moshaf): Promise<QuranAudioItem[]> {
    await this.refreshDownloaded(m);
    await this.quran.load().catch(() => {});
    const saved = new Set(this.downloaded()[m.id] ?? []);
    const dir = saved.size ? (await Filesystem.getUri({ path: folder(m), directory: Directory.Data })).uri : '';
    const artist = this.catalog.reciterName(reciter);
    const album = this.catalog.moshafName(m);
    return this.catalog.suras(m).map((sura) => ({
      url: saved.has(sura) ? `${dir}/${suraFile(sura)}` : m.server + suraFile(sura),
      title: this.quran.ready() ? this.quran.sura(sura).name : String(sura),
      artist,
      album,
      group: String(sura),
    }));
  }

  private async startNative(items: QuranAudioItem[], index: number, live: boolean, position = 0): Promise<void> {
    this.nativeItems = items;
    this.focus.claim('listen', () => this.stop());
    this.error.set(false);
    this.loading.set(true);
    this.playing.set(false);
    this.position.set(0);
    this.duration.set(0);
    this.pendingGroup = items[index].group;
    try {
      await this.nativePlayer.play({ session: 'listen', items, index, position: position || undefined, repeat: live ? 'off' : this.repeat(), speed: live ? 1 : this.speed(), live });
    } catch {
      this.fail();
    }
  }

  /** The native player's state: it moves on to the next sura by itself, stops from the notification or the sleep timer. */
  private onNative(s: QuranAudioState): void {
    const now = this.now();
    if (!now || s.session === 'mushaf' || s.session === 'ruqyah') return;
    if (s.index < 0) {
      this.reset();
      return;
    }
    if (this.pendingGroup !== undefined) {
      if (s.group !== this.pendingGroup) return;
      this.pendingGroup = undefined;
    }
    if (s.ended) {
      this.stop();
      return;
    }
    this.playing.set(s.playing);
    this.loading.set(s.buffering);
    this.error.set(s.error);
    this.position.set(s.position);
    this.duration.set(s.duration);
    this.sleepAt.set(s.sleepAt || null);
    if (now.kind === 'tracks') {
      if (s.index !== now.index && now.tracks[s.index]) this.now.set({ ...now, index: s.index });
      return;
    }
    const sura = Number(s.group);
    if (now.kind === 'sura' && sura && sura !== now.sura) {
      this.now.set({ ...now, sura });
      this.saveLast(now.reciter, now.moshaf, sura);
    }
  }

  private async suraSource(m: Moshaf, sura: number): Promise<string> {
    if (this.canDownload) {
      try {
        const path = `${folder(m)}/${suraFile(sura)}`;
        await Filesystem.stat({ path, directory: Directory.Data });
        const { uri } = await Filesystem.getUri({ path, directory: Directory.Data });
        return Capacitor.convertFileSrc(uri);
      } catch {
        /* not downloaded: stream */
      }
    }
    return m.server + suraFile(sura);
  }

  private restart(): Promise<void> {
    const now = this.now();
    if (now?.kind === 'radio') return this.playRadio(now.radio);
    if (now?.kind === 'sura') return this.playSura(now.reciter, now.moshaf, now.sura);
    if (now?.kind === 'tracks') return this.playAt(now.index);
    return Promise.resolve();
  }

  private async start(src: string, attempt = 0): Promise<void> {
    const token = ++this.token;
    this.focus.claim('listen', () => this.stop());
    this.release();
    this.error.set(false);
    this.loading.set(true);
    this.position.set(0);
    this.duration.set(0);
    const audio = new Audio();
    audio.preload = 'auto';
    audio.src = src;
    if (this.now()?.kind !== 'radio') audio.playbackRate = this.speed();
    const live = () => token === this.token;
    audio.onplaying = () => live() && (this.loading.set(false), this.playing.set(true));
    audio.onpause = () => live() && this.playing.set(false);
    audio.onwaiting = () => live() && this.loading.set(true);
    audio.oncanplay = () => live() && this.loading.set(false);
    audio.ondurationchange = () => live() && this.duration.set(Number.isFinite(audio.duration) ? audio.duration : 0);
    audio.ontimeupdate = () => live() && this.position.set(audio.currentTime);
    audio.onerror = () => live() && this.retry(src, attempt);
    audio.onended = () => live() && this.ended();
    this.audio = audio;
    this.setMediaSession();
    try {
      await audio.play();
    } catch {
      if (live()) this.retry(src, attempt);
    }
  }

  /** A stream that would not load or dropped: try twice more before showing the error. */
  private retry(src: string, attempt: number): void {
    if (attempt >= 2) {
      this.fail();
      return;
    }
    const token = this.token;
    const resume = this.audio && Number.isFinite(this.audio.duration) ? this.audio.currentTime : 0;
    this.release();
    this.loading.set(true);
    setTimeout(() => {
      if (token !== this.token) return;
      void this.start(src, attempt + 1).then(() => resume && this.seek(resume));
    }, 1500);
  }

  private ended(): void {
    const now = this.now();
    if (now?.kind === 'tracks') {
      if (this.repeat() === 'one') void this.playAt(now.index);
      else if (this.hasStep(1)) this.step(1);
      else this.stop();
      return;
    }
    if (now?.kind !== 'sura') {
      // A radio stream that closed: reconnect.
      void this.restart();
      return;
    }
    if (this.repeat() === 'one') void this.playSura(now.reciter, now.moshaf, now.sura);
    else if (this.hasStep(1)) this.step(1);
    else if (this.repeat() === 'all') void this.playAt(0);
    else this.stop();
  }

  private fail(): void {
    this.loading.set(false);
    this.playing.set(false);
    this.error.set(true);
  }

  private release(): void {
    const audio = this.audio;
    if (!audio) return;
    audio.onplaying = audio.onpause = audio.onwaiting = audio.oncanplay = audio.ondurationchange = null;
    audio.ontimeupdate = audio.onerror = audio.onended = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    this.audio = undefined;
  }

  private setMediaSession(): void {
    if (!('mediaSession' in navigator)) return;
    const now = this.now();
    if (!now) return;
    const ms = navigator.mediaSession;
    const t = this.current();
    ms.metadata = new MediaMetadata({ title: t?.title ?? '', artist: t?.live ? undefined : t?.artist, album: t?.album ?? 'الأُنس بالله' });
    ms.setActionHandler('play', () => this.toggle());
    ms.setActionHandler('pause', () => this.toggle());
    ms.setActionHandler('stop', () => this.stop());
    const list = now.kind !== 'radio';
    ms.setActionHandler('nexttrack', list ? () => this.step(1) : null);
    ms.setActionHandler('previoustrack', list ? () => this.step(-1) : null);
    ms.setActionHandler('seekto', list ? (d) => this.seek(d.seekTime ?? 0) : null);
  }
}

