import { Component, computed, inject, signal } from '@angular/core';
import {
  IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonSearchbar, IonSpinner, IonTitle, IonToolbar, NavController,
} from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { AudioCatalogService } from '../../core/audio/audio-catalog.service';
import { AudioPlayerService } from '../../core/audio/audio-player.service';
import { LibraryArtist, LibraryService } from '../../core/audio/library.service';
import { PlaylistsService } from '../../core/audio/playlists.service';
import { Track } from '../../core/audio/track';
import { TrackActionsService } from '../../shared/audio/track-actions.service';
import { TrackArtComponent } from '../../shared/audio/track-art.component';
import { TrackRowComponent } from '../../shared/audio/track-row.component';

/**
 * The audio home: the Quran (reciters, radio, the ten qira'at), ibtihalat and tawashih, recitations by more sheikhs,
 * anasheed without music for adults and children, and the user's own library (liked, playlists, downloads, recent).
 */
@Component({
  selector: 'app-audio',
  imports: [TranslatePipe, TrackArtComponent, TrackRowComponent, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonIcon, IonSearchbar, IonSpinner],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/more" [text]="''" [attr.aria-label]="'common.back' | translate" />
        </ion-buttons>
        <ion-title><ion-icon name="headset-outline" aria-hidden="true" /> {{ 'audio.title' | translate }}</ion-title>
      </ion-toolbar>
    </ion-header>

    <ion-content>
      <main>
        <ion-searchbar [value]="query()" (ionInput)="query.set($event.detail.value ?? '')" [debounce]="200"
                       [placeholder]="'audio.search' | translate" [attr.aria-label]="'audio.search' | translate" />

        @if (failed()) {
          <p class="empty" role="alert">{{ 'listen.loadFailed' | translate }}</p>
        } @else if (!library.ready()) {
          <div class="empty"><ion-spinner /></div>
        } @else if (query().trim()) {
          <p class="hint" role="status">{{ 'listen.resultCount' | translate: { n: results().length } }}</p>
          @for (t of results(); track t.id; let i = $index) {
            <app-track-row [track]="t" [showArt]="true" [subtitle]="true" (play)="player.playTracks(results(), i)"
                           (download)="actions.download(t)" (more)="actions.open(t, { list: results(), index: i })" />
          } @empty {
            <p class="empty">{{ 'listen.noResults' | translate }}</p>
          }
          <button type="button" class="card more-quran" (click)="go('/listen')">
            <ion-icon name="search-outline" aria-hidden="true" /> {{ 'audio.searchReciters' | translate }}
          </button>
        } @else {
          <h2 class="section">{{ 'audio.quran' | translate }}</h2>
          <div class="quran">
            <button type="button" class="card" (click)="go('/listen')"><ion-icon name="headset-outline" aria-hidden="true" />{{ 'listen.reciters' | translate }}</button>
            <button type="button" class="card" (click)="go('/listen', { tab: 'radio' })"><ion-icon name="radio-outline" aria-hidden="true" />{{ 'listen.radio' | translate }}</button>
            <button type="button" class="card" (click)="go('/listen', { tab: 'riwayat' })"><ion-icon name="library-outline" aria-hidden="true" />{{ 'audio.qiraat' | translate }}</button>
          </div>

          <h2 class="section">{{ 'audio.mine' | translate }}</h2>
          <div class="mine">
            <button type="button" class="card" (click)="go('/audio/list/liked')">
              <app-track-art art="liked" name="" /><span><strong>{{ 'audio.liked' | translate }}</strong><small>{{ 'audio.count' | translate: { n: lists.liked().length } }}</small></span>
            </button>
            <button type="button" class="card" (click)="go('/audio/playlists')">
              <app-track-art art="playlist" name="" /><span><strong>{{ 'audio.playlists' | translate }}</strong><small>{{ 'audio.playlistCount' | translate: { n: lists.playlists().length } }}</small></span>
            </button>
            <button type="button" class="card" (click)="go('/audio/list/downloads')">
              <app-track-art art="downloads" name="" /><span><strong>{{ 'audio.downloads' | translate }}</strong><small>{{ 'audio.downloadsHint' | translate }}</small></span>
            </button>
            <button type="button" class="card" (click)="go('/audio/list/recent')">
              <app-track-art art="recent" name="" /><span><strong>{{ 'audio.recent' | translate }}</strong><small>{{ 'audio.count' | translate: { n: lists.recent().length } }}</small></span>
            </button>
          </div>

          @if (lists.recent().length) {
            <h2 class="section">{{ 'audio.recent' | translate }}</h2>
            <div class="shelf">
              @for (t of lists.recent().slice(0, 12); track t.id; let i = $index) {
                <button type="button" class="tile" (click)="playRecent(i)">
                  <app-track-art [art]="t.art" [name]="t.artist || t.title" />
                  <strong dir="auto">{{ t.title }}</strong><small dir="auto">{{ t.artist }}</small>
                </button>
              }
            </div>
          }

          @for (s of library.sections(); track s.id) {
            <h2 class="section">{{ 'audio.sections.' + s.id | translate }}</h2>
            <p class="hint">{{ 'audio.sectionHints.' + s.id | translate }}</p>
            <div class="shelf">
              @for (a of s.artists; track a.id) {
                <button type="button" class="tile" (click)="openArtist(a)">
                  <app-track-art [art]="'artist:' + a.id" [name]="library.artistName(a)" />
                  <strong dir="auto">{{ library.artistName(a) }}</strong>
                  <small>{{ 'audio.count' | translate: { n: a.tracks.length } }}</small>
                </button>
              }
            </div>
          }
          <p class="source">{{ 'audio.source' | translate }}</p>
        }
      </main>
    </ion-content>
  `,
  styleUrl: './audio.scss',
  styles: `
    ion-title ion-icon { vertical-align: -3px; }
    .more-quran { display: flex; align-items: center; gap: 8px; width: 100%; margin-top: 10px; padding: 12px; color: var(--ion-color-primary); font: inherit; }
  `,
})
export class AudioPage {
  readonly library = inject(LibraryService);
  readonly player = inject(AudioPlayerService);
  readonly lists = inject(PlaylistsService);
  readonly actions = inject(TrackActionsService);
  private readonly catalog = inject(AudioCatalogService);
  private readonly nav = inject(NavController);
  readonly query = signal('');
  readonly failed = signal(false);
  readonly results = computed<Track[]>(() => (this.library.ready() ? this.library.search(this.query()) : []));

  ionViewWillEnter(): void {
    void this.player.init();
    void this.lists.load();
    this.library.load().catch(() => this.failed.set(true));
  }

  go(link: string, queryParams?: Record<string, string>): void {
    void this.nav.navigateForward(link, queryParams ? { queryParams } : undefined);
  }

  openArtist(a: LibraryArtist): void {
    this.go('/audio/artist/' + a.id);
  }

  /** A recent track plays with the others after it; a radio plays live. */
  async playRecent(index: number): Promise<void> {
    const t = this.lists.recent()[index];
    if (t.live) {
      await this.catalog.load().catch(() => {});
      const radio = this.catalog.radios().find((r) => 'radio:' + r.id === t.id);
      if (radio) void this.player.playRadio(radio);
      return;
    }
    const tracks = this.lists.recent().filter((x) => !x.live);
    void this.player.playTracks(tracks, tracks.indexOf(t), { from: 'recent' });
  }
}
