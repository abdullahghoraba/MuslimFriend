import { Injectable, inject } from '@angular/core';
import { ActionSheetButton, ActionSheetController, AlertController, NavController, ToastController } from '@ionic/angular';
import { TranslateService } from '@ngx-translate/core';
import { AudioPlayerService, DownloadAllResult, SPEEDS } from '../../core/audio/audio-player.service';
import { PlaylistsService } from '../../core/audio/playlists.service';
import { Track } from '../../core/audio/track';
import { intlLocale } from '../../core/models';
import { SettingsService } from '../../core/services/settings.service';

/** What a track's menu was opened from, for the actions that only make sense there. */
export interface TrackContext {
  /** The list it is in, to play the list from it. */
  list?: Track[];
  index?: number;
  /** A user playlist: offers «remove from this playlist». */
  playlistId?: string;
  /** The page already shows this artist. */
  onArtist?: boolean;
  /** How the page plays it (a reciter's sura plays with the rest of the recording). */
  play?: () => void;
}

/** The menus and dialogs shared by every audio page: a track's actions, playlists, downloads, sleep timer, speed. */
@Injectable({ providedIn: 'root' })
export class TrackActionsService {
  private readonly player = inject(AudioPlayerService);
  private readonly playlists = inject(PlaylistsService);
  private readonly sheets = inject(ActionSheetController);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  private readonly nav = inject(NavController);
  private readonly translate = inject(TranslateService);
  private readonly settings = inject(SettingsService);

  private t(key: string, params?: object): string {
    return this.translate.instant(key, params);
  }

  async toast(key: string, params?: object): Promise<void> {
    const toast = await this.toasts.create({ message: this.t(key, params), duration: 2200, position: 'top' });
    await toast.present();
  }

  /** A track's menu: play online, play next, like, add to a playlist, download or remove the download... */
  async open(track: Track, ctx: TrackContext = {}): Promise<void> {
    await this.playlists.load();
    const saved = this.player.isSaved(track);
    const liked = this.playlists.isLiked(track.id);
    const buttons: ActionSheetButton[] = [];
    if (!track.live) {
      buttons.push({
        text: this.t(saved ? 'audio.play' : 'audio.playOnline'),
        icon: saved ? 'play' : 'globe-outline',
        handler: () => void (ctx.play ? ctx.play() : ctx.list ? this.player.playTracks(ctx.list, ctx.index ?? 0, { from: ctx.playlistId }) : this.player.playTracks([track])),
      });
      if (this.player.now()?.kind === 'tracks') {
        buttons.push({ text: this.t('audio.playNext'), icon: 'play-forward-outline', handler: () => void this.queue(track, true) });
        buttons.push({ text: this.t('audio.addToQueue'), icon: 'list-outline', handler: () => void this.queue(track, false) });
      }
    }
    buttons.push({
      text: this.t(liked ? 'audio.unlike' : 'audio.like'),
      icon: liked ? 'heart' : 'heart-outline',
      handler: () => void this.like(track),
    });
    if (!track.live) buttons.push({ text: this.t('audio.addToPlaylist'), icon: 'add-outline', handler: () => void this.addToPlaylist([track]) });
    if (this.player.canDownload && !track.live) {
      buttons.push(saved
        ? { text: this.t('audio.removeDownload'), icon: 'trash-outline', role: 'destructive', handler: () => void this.player.deleteTrack(track) }
        : { text: this.t('audio.download'), icon: 'cloud-download-outline', handler: () => void this.download(track) });
    }
    const artist = this.artistLink(track);
    if (artist && !ctx.onArtist) buttons.push({ text: this.t('audio.goToArtist'), icon: 'person-outline', handler: () => void this.nav.navigateForward(artist) });
    if (ctx.playlistId && ctx.index !== undefined) {
      const at = ctx.index;
      buttons.push({ text: this.t('audio.removeFromPlaylist'), icon: 'remove-outline', role: 'destructive', handler: () => void this.playlists.removeAt(ctx.playlistId!, at) });
    }
    buttons.push({ text: this.t('common.cancel'), role: 'cancel' });
    const sheet = await this.sheets.create({ header: track.title, subHeader: track.artist, buttons });
    await sheet.present();
  }

  /** The page of the artist or reciter [track] is by. */
  artistLink(track: Track): string | null {
    const art = track.art ?? '';
    if (art.startsWith('artist:')) return '/audio/artist/' + art.slice(7);
    if (art.startsWith('reciter:')) return '/listen/' + art.slice(8);
    return null;
  }

  async like(track: Track): Promise<void> {
    const liked = await this.playlists.toggleLike(track);
    await this.toast(liked ? 'audio.likedToast' : 'audio.unlikedToast');
  }

  async queue(track: Track, next: boolean): Promise<void> {
    await this.player.enqueue(track, next);
    await this.toast(next ? 'audio.willPlayNext' : 'audio.addedToQueue');
  }

  async download(track: Track): Promise<void> {
    const ok = await this.player.downloadTrack(track);
    await this.toast(ok ? 'listen.downloaded' : 'listen.downloadFailed');
  }

  /** Asks which playlist (or a new one) to add [tracks] to. */
  async addToPlaylist(tracks: Track[]): Promise<void> {
    await this.playlists.load();
    const lists = this.playlists.playlists();
    if (!lists.length) {
      await this.newPlaylist(tracks);
      return;
    }
    const alert = await this.alerts.create({
      header: this.t('audio.addToPlaylist'),
      inputs: lists.map((p, i) => ({ type: 'radio' as const, label: `${p.name} (${p.tracks.length})`, value: p.id, checked: i === 0 })),
      buttons: [
        { text: this.t('audio.newPlaylist'), handler: () => void this.newPlaylist(tracks) },
        { text: this.t('common.cancel'), role: 'cancel' },
        { text: this.t('common.add'), role: 'confirm' },
      ],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values: string }>();
    if (role !== 'confirm' || !data?.values) return;
    const added = await this.playlists.add(data.values, tracks);
    const name = this.playlists.playlist(data.values)?.name ?? '';
    await this.toast(added ? 'audio.addedTo' : 'audio.alreadyIn', { name });
  }

  /** Asks for a name, then makes the playlist (with [tracks] in it). */
  async newPlaylist(tracks: Track[] = []): Promise<string | null> {
    const name = await this.askName('audio.newPlaylist', '');
    if (!name) return null;
    const p = await this.playlists.create(name, tracks);
    await this.toast(tracks.length ? 'audio.addedTo' : 'audio.created', { name: p.name });
    return p.id;
  }

  async askName(header: string, value: string): Promise<string | null> {
    const alert = await this.alerts.create({
      header: this.t(header),
      inputs: [{ name: 'name', type: 'text', value, placeholder: this.t('audio.playlistName'), attributes: { maxlength: 60 } }],
      buttons: [{ text: this.t('common.cancel'), role: 'cancel' }, { text: this.t('common.save'), role: 'confirm' }],
    });
    await alert.present();
    const { role, data } = await alert.onDidDismiss<{ values: { name: string } }>();
    const name = data?.values?.name?.trim();
    return role === 'confirm' && name ? name : null;
  }

  async confirm(header: string, message: string, ok: string): Promise<boolean> {
    const alert = await this.alerts.create({
      header,
      message,
      buttons: [{ text: this.t('common.cancel'), role: 'cancel' }, { text: ok, role: 'destructive' }],
    });
    await alert.present();
    return (await alert.onDidDismiss()).role === 'destructive';
  }

  /**
   * «Download all» of a list: says how many and how big, and offers to listen online instead. Downloads one after
   * another, then says how it went.
   */
  async downloadAll(key: string, tracks: Track[]): Promise<void> {
    await this.player.refreshSaved(tracks);
    const todo = tracks.filter((x) => !x.live && !this.player.isSaved(x));
    if (!todo.length) {
      await this.toast('listen.allDownloaded');
      return;
    }
    const bytes = todo.reduce((s, x) => s + (x.size ?? 0), 0);
    const count = todo.length;
    const alert = await this.alerts.create({
      header: this.t('listen.downloadAllTitle'),
      message: bytes && todo.every((x) => x.size) ? this.t('listen.downloadAllText', { count, size: this.size(bytes) }) : this.t('listen.downloadAllTextNoSize', { count }),
      buttons: [
        { text: this.t('common.cancel'), role: 'cancel' },
        { text: this.t('audio.listenOnline'), role: 'online' },
        { text: this.t('listen.download'), role: 'confirm' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    if (role === 'online') {
      await this.player.playTracks(tracks);
      return;
    }
    if (role !== 'confirm') return;
    this.report(await this.player.downloadTracks(key, tracks));
  }

  private report(result: DownloadAllResult): void {
    const message =
      result.stopped === 'failing' ? 'listen.downloadsStopped'
      : result.stopped === 'busy' ? 'listen.downloadBusy'
      : result.stopped ? null
      : result.failed ? 'listen.someFailed'
      : 'listen.allDownloaded';
    if (message) void this.toast(message, { count: result.failed });
  }

  size(bytes: number): string {
    const gb = bytes >= 1e9;
    return new Intl.NumberFormat(intlLocale(this.settings.settings().language), {
      style: 'unit', unit: gb ? 'gigabyte' : 'megabyte', maximumFractionDigits: gb ? 1 : 0,
    }).format(gb ? bytes / 1e9 : Math.max(1, bytes / 1e6));
  }

  async sleep(): Promise<void> {
    const sheet = await this.sheets.create({
      header: this.t('listen.sleep'),
      buttons: [
        ...[15, 30, 45, 60, 90].map((n) => ({ text: this.t('listen.sleepMinutes', { n }), handler: () => this.player.setSleep(n) })),
        ...(this.player.sleepAt() !== null ? [{ text: this.t('listen.sleepOff'), role: 'destructive', handler: () => this.player.setSleep(0) }] : []),
        { text: this.t('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  async speed(): Promise<void> {
    const sheet = await this.sheets.create({
      header: this.t('audio.speed'),
      buttons: [
        ...SPEEDS.map((s) => ({ text: (this.player.speed() === s ? '✓ ' : '') + s + '×', handler: () => this.player.setSpeed(s) })),
        { text: this.t('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }
}
