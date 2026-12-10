import { Component, computed, inject, input, signal } from '@angular/core';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonItem, IonProgressBar, IonReorder, IonReorderGroup,
  IonSearchbar, IonSpinner, IonTitle, IonToolbar, NavController, ReorderEndCustomEvent,
} from '@ionic/angular';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AudioPlayerService } from '../../core/audio/audio-player.service';
import { LibraryService } from '../../core/audio/library.service';
import { PlaylistsService } from '../../core/audio/playlists.service';
import { Track } from '../../core/audio/track';
import { searchMatches } from '../../core/util/search';
import { TrackActionsService } from '../../shared/audio/track-actions.service';
import { TrackArtComponent } from '../../shared/audio/track-art.component';
import { TrackRowComponent } from '../../shared/audio/track-row.component';

type Kind = 'artist' | 'liked' | 'downloads' | 'recent' | 'playlist';

/**
 * A list of tracks: an artist's (ibtihalat, anasheed...), liked tracks, downloads, recently played, or one of the
 * user's playlists (rename, reorder, delete). Play all, shuffle, download all (or listen online), add all to a playlist.
 */
@Component({
  selector: 'app-audio-list',
  imports: [
    TranslatePipe, TrackArtComponent, TrackRowComponent, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonButton, IonContent,
    IonIcon, IonSpinner, IonSearchbar, IonProgressBar, IonReorderGroup, IonReorder, IonItem,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/audio" [text]="''" [attr.aria-label]="'common.back' | translate" />
        </ion-buttons>
        <ion-title>{{ title() }}</ion-title>
        @if (kind() === 'playlist') {
          <ion-buttons slot="end">
            <ion-button (click)="reordering.set(!reordering())" [attr.aria-pressed]="reordering()"
                        [attr.aria-label]="(reordering() ? 'common.finishReorder' : 'common.reorder') | translate">
              <ion-icon slot="icon-only" [name]="reordering() ? 'checkmark' : 'swap-vertical-outline'" aria-hidden="true" />
            </ion-button>
            <ion-button (click)="rename()" [attr.aria-label]="'audio.rename' | translate">
              <ion-icon slot="icon-only" name="pencil-outline" aria-hidden="true" />
            </ion-button>
            <ion-button (click)="deletePlaylist()" [attr.aria-label]="'audio.deletePlaylist' | translate">
              <ion-icon slot="icon-only" name="trash-outline" aria-hidden="true" />
            </ion-button>
          </ion-buttons>
        }
      </ion-toolbar>
    </ion-header>

    <ion-content>
      @if (failed()) {
        <p class="empty" role="alert">{{ 'listen.loadFailed' | translate }}</p>
      } @else if (!ready()) {
        <div class="empty"><ion-spinner /></div>
      } @else {
        <main>
          <div class="hero">
            <app-track-art [art]="art()" [name]="kind() === 'artist' ? title() : ''" />
            <div class="meta">
              <h1 dir="auto">{{ title() }}</h1>
              <small>{{ 'audio.count' | translate: { n: tracks().length } }}@if (minutes()) { · {{ 'audio.minutes' | translate: { n: minutes() } }} }</small>
              @if (kind() === 'artist') { <small>{{ 'audio.sections.' + section() | translate }}</small> }
            </div>
          </div>

          @if (tracks().length) {
            <div class="actions">
              <ion-button (click)="playAll()"><ion-icon slot="start" name="play" aria-hidden="true" />{{ 'listen.playAll' | translate }}</ion-button>
              <ion-button fill="outline" (click)="shuffleAll()"><ion-icon slot="start" name="shuffle-outline" aria-hidden="true" />{{ 'audio.shuffle' | translate }}</ion-button>
              <span class="grow"></span>
              @if (kind() !== 'playlist') {
                <ion-button fill="clear" (click)="actions.addToPlaylist(tracks())" [attr.aria-label]="'audio.addAllToPlaylist' | translate">
                  <ion-icon slot="icon-only" name="add-outline" aria-hidden="true" />
                </ion-button>
              }
              @if (kind() === 'recent') {
                <ion-button fill="clear" (click)="clearRecent()" [attr.aria-label]="'audio.clearRecent' | translate">
                  <ion-icon slot="icon-only" name="trash-outline" aria-hidden="true" />
                </ion-button>
              }
            </div>

            @if (player.canDownload && kind() !== 'downloads') {
              <section class="card downloads">
                @if (player.trackQueue(); as q) {
                  @if (q.key === key()) {
                    <p role="status">{{ 'listen.downloadingAll' | translate: { done: q.done, total: q.total } }}</p>
                    <ion-progress-bar [value]="q.total ? q.done / q.total : 0" />
                    <ion-button fill="clear" size="small" (click)="player.cancelTrackDownloads()">
                      <ion-icon slot="start" name="close-outline" aria-hidden="true" />{{ 'listen.stopDownloads' | translate }}
                    </ion-button>
                  } @else {
                    <p>{{ 'listen.downloadBusy' | translate }}</p>
                  }
                } @else {
                  <p>{{ 'audio.savedCount' | translate: { count: savedCount(), total: tracks().length } }} · {{ 'audio.onlineHint' | translate }}</p>
                  @if (savedCount() < tracks().length) {
                    <ion-button fill="outline" size="small" (click)="actions.downloadAll(key(), tracks())">
                      <ion-icon slot="start" name="cloud-download-outline" aria-hidden="true" />{{ 'listen.downloadAll' | translate }}
                    </ion-button>
                  }
                }
              </section>
            }

            @if (tracks().length > 12) {
              <ion-searchbar [value]="query()" (ionInput)="query.set($event.detail.value ?? '')"
                             [placeholder]="'quran.filter' | translate" [attr.aria-label]="'quran.filter' | translate" />
            }

            @if (reordering()) {
              <ion-reorder-group [disabled]="false" (ionItemReorder)="reorder($event)">
                @for (t of tracks(); track $index) {
                  <ion-item lines="full">
                    <span class="reorder-title" dir="auto">{{ t.title }}<small dir="auto">{{ t.artist }}</small></span>
                    <ion-reorder slot="end" />
                  </ion-item>
                }
              </ion-reorder-group>
            } @else {
              @for (t of shown(); track t.i) {
                <app-track-row [track]="t.track" [number]="t.i + 1" [showArt]="kind() !== 'artist'" [subtitle]="kind() !== 'artist'"
                               (play)="play(t.i)" (download)="actions.download(t.track)"
                               (more)="actions.open(t.track, { list: tracks(), index: t.i, playlistId: kind() === 'playlist' ? id() : undefined, onArtist: kind() === 'artist' })" />
              } @empty {
                <p class="empty">{{ 'listen.noResults' | translate }}</p>
              }
            }
          } @else {
            <div class="empty">
              <ion-icon [name]="emptyIcon()" aria-hidden="true" />
              <p>{{ 'audio.empty.' + kind() | translate }}</p>
              <ion-button fill="outline" (click)="browse()">{{ 'audio.browse' | translate }}</ion-button>
            </div>
          }

          @if (kind() === 'artist') {
            <p class="source">{{ (pd() ? 'audio.sourcePd' : 'audio.sourceShared') | translate }}</p>
          }
        </main>
      }
    </ion-content>
  `,
  styleUrl: './audio.scss',
  styles: `
    .empty ion-icon { font-size: 44px; }
    .reorder-title { display: flex; flex-direction: column; padding: 8px 0; font-size: 0.92rem; }
    .reorder-title small { color: var(--app-muted); font-size: 0.75rem; }
  `,
})
export class AudioListPage {
  /** Route parameter: the artist's id, «liked», «downloads», «recent» or a playlist's id. */
  readonly id = input.required<string>();
  /** Route data: 'artist' for /audio/artist/:id, else a list. */
  readonly mode = input<'artist' | 'list'>('list');

  readonly library = inject(LibraryService);
  readonly player = inject(AudioPlayerService);
  readonly lists = inject(PlaylistsService);
  readonly actions = inject(TrackActionsService);
  private readonly translate = inject(TranslateService);
  private readonly nav = inject(NavController);
  readonly failed = signal(false);
  readonly query = signal('');
  readonly reordering = signal(false);
  private readonly loaded = signal(false);

  readonly kind = computed<Kind>(() => {
    if (this.mode() === 'artist') return 'artist';
    const id = this.id();
    return id === 'liked' || id === 'downloads' || id === 'recent' ? id : 'playlist';
  });
  readonly artist = computed(() => (this.kind() === 'artist' && this.library.ready() ? this.library.artist(this.id()) : undefined));
  readonly ready = computed(() => this.loaded() && (this.kind() !== 'artist' || this.library.ready()));
  readonly section = computed(() => this.library.sectionOf(this.id()) ?? '');
  readonly pd = computed(() => this.artist()?.pd ?? false);
  readonly key = computed(() => this.kind() + ':' + this.id());

  readonly tracks = computed<Track[]>(() => {
    switch (this.kind()) {
      case 'artist': {
        const a = this.artist();
        return a ? this.library.tracks(a) : [];
      }
      case 'liked': return this.lists.liked();
      case 'recent': return this.lists.recent().filter((t) => !t.live);
      case 'downloads': return Object.values(this.player.savedTracks());
      default: return this.lists.playlist(this.id())?.tracks ?? [];
    }
  });
  /** The tracks matching the filter, with their place in the whole list. */
  readonly shown = computed(() => {
    const q = this.query().trim();
    return this.tracks().map((track, i) => ({ track, i })).filter((x) => !q || searchMatches(q, x.track.title, x.track.artist));
  });
  readonly title = computed(() => {
    const k = this.kind();
    if (k === 'artist') return this.artist() ? this.library.artistName(this.artist()!) : '';
    if (k === 'playlist') return this.lists.playlist(this.id())?.name ?? '';
    return this.translate.instant('audio.' + k);
  });
  readonly art = computed(() => {
    const k = this.kind();
    return k === 'artist' ? 'artist:' + this.id() : k === 'playlist' ? 'playlist' : k;
  });
  readonly minutes = computed(() => Math.round(this.tracks().reduce((s, t) => s + (t.duration ?? 0), 0) / 60));
  readonly savedCount = computed(() => {
    this.player.downloaded();
    this.player.savedTracks();
    return this.tracks().filter((t) => this.player.isSaved(t)).length;
  });
  readonly emptyIcon = computed(() => ({ liked: 'heart-outline', downloads: 'cloud-download-outline', recent: 'time-outline' } as Record<string, string>)[this.kind()] ?? 'list-outline');

  ionViewWillEnter(): void {
    void this.player.init().then(async () => {
      await this.lists.load();
      if (this.kind() === 'artist') await this.library.load();
      this.loaded.set(true);
      await this.player.refreshSaved(this.tracks());
    }).catch(() => this.failed.set(true));
  }

  play(index: number): void {
    const t = this.tracks()[index];
    if (this.player.current()?.id === t?.id) this.player.toggle();
    else void this.player.playTracks(this.tracks(), index, { from: this.key() });
  }

  playAll(): void {
    this.player.shuffle.set(false);
    void this.player.playTracks(this.tracks(), 0, { from: this.key() });
  }

  shuffleAll(): void {
    void this.player.playTracks(this.tracks(), 0, { shuffle: true, from: this.key() });
  }

  async reorder(ev: ReorderEndCustomEvent | Event): Promise<void> {
    const detail = (ev as CustomEvent<{ from: number; to: number; complete: (data?: boolean | unknown[]) => unknown }>).detail;
    detail.complete(false);
    await this.lists.move(this.id(), detail.from, detail.to);
  }

  async rename(): Promise<void> {
    const p = this.lists.playlist(this.id());
    if (!p) return;
    const name = await this.actions.askName('audio.rename', p.name);
    if (name) await this.lists.rename(p.id, name);
  }

  async deletePlaylist(): Promise<void> {
    const p = this.lists.playlist(this.id());
    if (!p) return;
    const ok = await this.actions.confirm(this.translate.instant('audio.deletePlaylist'), p.name, this.translate.instant('common.delete'));
    if (!ok) return;
    await this.lists.remove(p.id);
    void this.nav.back();
  }

  async clearRecent(): Promise<void> {
    const ok = await this.actions.confirm(this.translate.instant('audio.clearRecent'), '', this.translate.instant('common.delete'));
    if (ok) await this.lists.clearRecent();
  }

  browse(): void {
    void this.nav.navigateBack('/audio');
  }
}
