import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import {
  IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonRange, IonSpinner, IonTitle, IonToolbar, NavController,
} from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { AudioPlayerService } from '../../core/audio/audio-player.service';
import { PlaylistsService } from '../../core/audio/playlists.service';
import { clock } from '../../core/audio/track';
import { SettingsService } from '../../core/services/settings.service';
import { TrackArtComponent } from '../../shared/audio/track-art.component';
import { TrackActionsService } from '../../shared/audio/track-actions.service';

/**
 * The full player: large artwork, like, seek bar, shuffle / previous / play / next / repeat, sleep timer, speed,
 * download, add to a playlist, and the queue («up next») to jump anywhere in it.
 */
@Component({
  selector: 'app-player',
  imports: [TranslatePipe, TrackArtComponent, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, IonRange, IonSpinner],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-button (click)="close()" [attr.aria-label]="'common.close' | translate">
            <ion-icon slot="icon-only" name="chevron-down" aria-hidden="true" />
          </ion-button>
        </ion-buttons>
        <ion-title>{{ 'audio.nowPlaying' | translate }}</ion-title>
        @if (player.current(); as t) {
          <ion-buttons slot="end">
            <ion-button (click)="actions.open(t, { onArtist: false })" [attr.aria-label]="'audio.more' | translate">
              <ion-icon slot="icon-only" name="ellipsis-vertical" aria-hidden="true" />
            </ion-button>
          </ion-buttons>
        }
      </ion-toolbar>
    </ion-header>

    <ion-content>
      @if (player.current(); as t) {
        <main>
          <div class="art-wrap"><app-track-art class="big" [art]="t.art" [name]="t.artist || t.title" /></div>

          <div class="title-row">
            <div class="text">
              <h1 dir="auto">{{ t.title }}</h1>
              <button type="button" class="artist" (click)="goToArtist()" [disabled]="!actions.artistLink(t)" dir="auto">{{ t.artist }}</button>
              @if (t.album) { <small dir="auto">{{ t.album }}</small> }
            </div>
            <button type="button" class="icon-btn like" [class.on]="liked()" (click)="actions.like(t)"
                    [attr.aria-pressed]="liked()" [attr.aria-label]="(liked() ? 'audio.unlike' : 'audio.like') | translate">
              <ion-icon [name]="liked() ? 'heart' : 'heart-outline'" aria-hidden="true" />
            </button>
          </div>

          @if (player.error()) { <p class="error" role="alert">{{ 'listen.error' | translate }}</p> }

          @if (t.live) {
            <p class="live-row"><span class="live" [class.on]="player.playing()">{{ 'listen.live' | translate }}</span></p>
          } @else {
            <div class="seek" dir="ltr">
              <ion-range [min]="0" [max]="max()" [step]="1" [value]="dragging() ?? player.position()"
                         (ionKnobMoveStart)="dragging.set(player.position())" (ionInput)="dragging.set(+$event.detail.value)"
                         (ionChange)="seek(+$event.detail.value)" [attr.aria-label]="'listen.seek' | translate" />
              <div class="times"><small>{{ clock(dragging() ?? player.position()) }}</small><small>-{{ clock(max() - (dragging() ?? player.position())) }}</small></div>
            </div>
          }

          <div class="controls">
            <button type="button" class="icon-btn" [class.on]="player.shuffle()" [disabled]="!lists()" (click)="player.toggleShuffle()"
                    [attr.aria-pressed]="player.shuffle()" [attr.aria-label]="'audio.shuffle' | translate">
              <ion-icon name="shuffle-outline" aria-hidden="true" />
            </button>
            <button type="button" class="icon-btn step" [disabled]="!player.hasStep(-1)" (click)="player.step(-1)" [attr.aria-label]="'audio.previous' | translate">
              <ion-icon [name]="rtl() ? 'play-skip-forward' : 'play-skip-back'" aria-hidden="true" />
            </button>
            <button type="button" class="main" (click)="player.error() ? retry() : player.toggle()"
                    [attr.aria-label]="(player.error() ? 'listen.retry' : player.playing() ? 'listen.pause' : 'listen.play') | translate">
              @if (player.loading() && !player.error()) {
                <ion-spinner name="crescent" />
              } @else {
                <ion-icon [name]="player.error() ? 'refresh-outline' : player.playing() ? 'pause' : 'play'" aria-hidden="true" />
              }
            </button>
            <button type="button" class="icon-btn step" [disabled]="!player.hasStep(1)" (click)="player.step(1)" [attr.aria-label]="'audio.next' | translate">
              <ion-icon [name]="rtl() ? 'play-skip-back' : 'play-skip-forward'" aria-hidden="true" />
            </button>
            <button type="button" class="icon-btn repeat" [class.on]="player.repeat() !== 'off'" [disabled]="t.live" (click)="player.cycleRepeat()"
                    [attr.aria-label]="('audio.repeat.' + player.repeat()) | translate">
              <ion-icon name="repeat-outline" aria-hidden="true" />
              @if (player.repeat() === 'one') { <span class="one" aria-hidden="true">1</span> }
            </button>
          </div>

          <div class="secondary">
            <button type="button" class="chip" [class.on]="player.sleepAt() !== null" (click)="actions.sleep()">
              <ion-icon name="moon-outline" aria-hidden="true" />
              @if (player.sleepAt(); as at) { {{ 'listen.sleepLeft' | translate: { n: minutesLeft(at) } }} } @else { {{ 'listen.sleep' | translate }} }
            </button>
            @if (!t.live) {
              <button type="button" class="chip" [class.on]="player.speed() !== 1" (click)="actions.speed()" [attr.aria-label]="'audio.speed' | translate">
                <ion-icon name="speedometer-outline" aria-hidden="true" /> <bdi dir="ltr">{{ player.speed() }}×</bdi>
              </button>
              <button type="button" class="chip" (click)="actions.addToPlaylist([t])">
                <ion-icon name="add-outline" aria-hidden="true" /> {{ 'audio.playlist' | translate }}
              </button>
              @if (player.canDownload) {
                @if (player.progressOf(t); as p) {
                  <span class="chip" role="status"><ion-icon name="cloud-download-outline" aria-hidden="true" /> {{ (p * 100).toFixed(0) }}%</span>
                } @else if (player.isSaved(t)) {
                  <span class="chip on"><ion-icon name="checkmark-circle" aria-hidden="true" /> {{ 'audio.saved' | translate }}</span>
                } @else {
                  <button type="button" class="chip" (click)="actions.download(t)">
                    <ion-icon name="cloud-download-outline" aria-hidden="true" /> {{ 'listen.download' | translate }}
                  </button>
                }
              }
            }
          </div>

          @if (player.upNext(); as q) {
            @if (q.tracks.length > 1) {
              <h2 class="section">{{ 'audio.upNext' | translate }}</h2>
              <ol class="queue">
                @for (x of q.tracks; track $index; let i = $index) {
                  @if (i >= q.index - 1 && i < q.index + 40) {
                    <li [class.on]="i === q.index">
                      <button type="button" (click)="player.playAt(i)" [attr.aria-current]="i === q.index ? 'true' : null">
                        <span class="n">
                          @if (i === q.index) { <ion-icon [name]="player.playing() ? 'volume-high-outline' : 'pause'" aria-hidden="true" /> } @else { {{ i + 1 }} }
                        </span>
                        <span class="body"><strong dir="auto">{{ x.title }}</strong><small dir="auto">{{ x.artist }}</small></span>
                        @if (x.duration) { <small class="dur">{{ clock(x.duration) }}</small> }
                      </button>
                    </li>
                  }
                }
              </ol>
            }
          }
        </main>
      } @else {
        <div class="empty">
          <ion-icon name="headset-outline" aria-hidden="true" />
          <p>{{ 'audio.nothingPlaying' | translate }}</p>
          <ion-button fill="outline" (click)="browse()">{{ 'audio.title' | translate }}</ion-button>
        </div>
      }
    </ion-content>
  `,
  styles: `
    main { max-width: 560px; margin: 0 auto; padding: 4px 20px 24px; }
    .art-wrap { display: grid; place-items: center; padding: 8px 0 18px; }
    app-track-art.big { --art-size: min(72vw, 300px); --art-radius: 20px; box-shadow: 0 16px 40px rgb(0 0 0 / 0.28); }
    .title-row { display: flex; align-items: flex-start; gap: 8px; }
    .text { flex: 1; min-width: 0; }
    h1 { margin: 0 0 2px; font-size: 1.35rem; line-height: 1.35; }
    .artist { background: none; border: 0; padding: 0; color: var(--ion-color-primary); font: inherit; font-size: 0.95rem; text-align: start; }
    .artist:disabled { color: var(--app-muted); opacity: 1; }
    .text small { display: block; color: var(--app-muted); font-size: 0.8rem; margin-top: 2px; }
    .icon-btn { position: relative; width: 48px; height: 48px; display: grid; place-items: center; flex: 0 0 auto; background: none; border: 0; border-radius: 50%;
      color: var(--ion-text-color); font-size: 24px; }
    .icon-btn:disabled { opacity: 0.35; }
    .icon-btn.on { color: var(--ion-color-primary); }
    .like.on { color: #d64541; }
    .one { position: absolute; top: 9px; inset-inline-end: 8px; font-size: 0.62rem; font-weight: 700; background: var(--ion-color-primary); color: #fff; border-radius: 999px; min-width: 14px; height: 14px; line-height: 14px; }
    .error { color: var(--ion-color-danger); margin: 6px 0; }
    .seek { margin-top: 8px; }
    .seek ion-range { --bar-height: 4px; --knob-size: 16px; padding: 0; }
    .times { display: flex; justify-content: space-between; }
    .times small { color: var(--app-muted); font-variant-numeric: tabular-nums; font-size: 0.75rem; }
    .live-row { text-align: center; }
    .live { font-size: 0.75rem; padding: 2px 10px; border-radius: 999px; border: 1px solid var(--app-border); color: var(--app-muted); }
    .live.on { background: #c62828; border-color: #c62828; color: #fff; }
    .controls { display: flex; align-items: center; justify-content: space-between; margin: 10px 0 6px; }
    .step { font-size: 30px; width: 56px; height: 56px; }
    .main { width: 72px; height: 72px; display: grid; place-items: center; border: 0; border-radius: 50%; background: var(--ion-color-primary); color: var(--ion-color-primary-contrast);
      font-size: 34px; box-shadow: 0 6px 16px rgb(0 0 0 / 0.2); }
    .main ion-spinner { color: inherit; }
    .secondary { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin: 8px 0 4px; }
    .chip { display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border-radius: 999px; border: 1px solid var(--app-border); background: var(--app-surface);
      color: var(--ion-text-color); font: inherit; font-size: 0.85rem; }
    .chip.on { border-color: var(--ion-color-primary); color: var(--ion-color-primary); }
    .section { font-size: 1rem; margin: 22px 0 6px; }
    .queue { list-style: none; margin: 0; padding: 0; }
    .queue button { width: 100%; display: flex; align-items: center; gap: 10px; padding: 8px 4px; background: none; border: 0; border-bottom: 1px solid var(--app-border);
      color: inherit; font: inherit; text-align: start; }
    .queue li.on button { color: var(--ion-color-primary); }
    .n { width: 28px; text-align: center; color: var(--app-muted); font-variant-numeric: tabular-nums; font-size: 0.8rem; flex: 0 0 auto; }
    .on .n { color: var(--ion-color-primary); font-size: 1.1rem; }
    .body { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .body strong, .body small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .body strong { font-weight: 500; font-size: 0.92rem; }
    .body small, .dur { color: var(--app-muted); font-size: 0.75rem; }
    .empty { display: grid; place-items: center; gap: 8px; padding: 80px 20px; color: var(--app-muted); text-align: center; }
    .empty ion-icon { font-size: 48px; }
  `,
})
export class PlayerPage {
  readonly player = inject(AudioPlayerService);
  readonly actions = inject(TrackActionsService);
  private readonly playlists = inject(PlaylistsService);
  private readonly settings = inject(SettingsService);
  private readonly nav = inject(NavController);
  readonly clock = clock;
  /** The knob's position while it is dragged (the bar does not jump back meanwhile). */
  readonly dragging = signal<number | null>(null);
  private readonly now = signal(Date.now());

  readonly rtl = computed(() => ['ar', 'ur', 'fa'].includes(this.settings.settings().language));
  readonly liked = computed(() => {
    const t = this.player.current();
    return !!t && this.playlists.liked().some((x) => x.id === t.id);
  });
  /** Shuffle is for lists of tracks (an artist, a playlist), not a reciter's suras in order. */
  readonly lists = computed(() => this.player.now()?.kind === 'tracks');
  readonly max = computed(() => Math.max(1, this.player.duration() || this.player.current()?.duration || 0));

  constructor() {
    void this.playlists.load();
    const timer = setInterval(() => this.now.set(Date.now()), 20_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  seek(seconds: number): void {
    this.dragging.set(null);
    this.player.seek(seconds);
  }

  minutesLeft(at: number): number {
    return Math.max(1, Math.ceil((at - this.now()) / 60_000));
  }

  goToArtist(): void {
    const t = this.player.current();
    const link = t && this.actions.artistLink(t);
    if (link) void this.nav.navigateForward(link);
  }

  close(): void {
    void this.nav.back();
  }

  browse(): void {
    void this.nav.navigateRoot('/audio');
  }

  retry(): void {
    const now = this.player.now();
    if (now?.kind === 'radio') void this.player.playRadio(now.radio);
    else if (now?.kind === 'sura') void this.player.playSura(now.reciter, now.moshaf, now.sura);
    else if (now?.kind === 'tracks') void this.player.playAt(now.index);
  }
}
