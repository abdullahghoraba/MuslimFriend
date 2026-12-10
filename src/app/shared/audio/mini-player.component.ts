import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { IonIcon, IonSpinner, NavController } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { AudioPlayerService } from '../../core/audio/audio-player.service';
import { PlaylistsService } from '../../core/audio/playlists.service';
import { SettingsService } from '../../core/services/settings.service';
import { TrackArtComponent } from './track-art.component';

/** Pages with their own player or a full-screen task: no mini player over them. */
const HIDDEN = /^\/(player|mushaf|mushaf-edition|onboarding|overlay|hifz|studio)(\/|$|\?)/;

/**
 * The player docked above the tab bar (or the page's footer) on every page while something plays, like a music
 * app's: the artwork, title and artist open the full player; play / pause, next, and close.
 */
@Component({
  selector: 'app-mini-player',
  imports: [TranslatePipe, IonIcon, IonSpinner, TrackArtComponent],
  host: { '[class.shown]': 'shown()', '[style.bottom.px]': 'bottom()' },
  template: `
    @if (shown() && player.current(); as t) {
      <div class="bar" role="group" [attr.aria-label]="'listen.player' | translate">
        <div class="progress" [style.width.%]="progress()"></div>
        <button type="button" class="open" (click)="openFull()" [attr.aria-label]="('audio.openPlayer' | translate) + ': ' + t.title">
          <app-track-art [art]="t.art" [name]="t.artist || t.title" />
          <span class="text">
            <strong dir="auto">{{ t.title }}</strong>
            <small dir="auto">
              @if (player.error()) { <span class="err">{{ 'listen.error' | translate }}</span> }
              @else if (t.live) { <span class="live" [class.on]="player.playing()">{{ 'listen.live' | translate }}</span> {{ t.artist }} }
              @else { {{ t.artist }} }
            </small>
          </span>
        </button>
        <button type="button" class="ctl" (click)="player.error() ? retry() : player.toggle()"
                [attr.aria-label]="(player.error() ? 'listen.retry' : player.playing() ? 'listen.pause' : 'listen.play') | translate">
          @if (player.loading() && !player.error()) {
            <ion-spinner name="crescent" />
          } @else {
            <ion-icon [name]="player.error() ? 'refresh-outline' : player.playing() ? 'pause' : 'play'" aria-hidden="true" />
          }
        </button>
        @if (player.hasStep(1)) {
          <button type="button" class="ctl" (click)="player.step(1)" [attr.aria-label]="'audio.next' | translate">
            <ion-icon [name]="rtl() ? 'play-skip-back' : 'play-skip-forward'" aria-hidden="true" />
          </button>
        }
        <button type="button" class="ctl close" (click)="player.stop()" [attr.aria-label]="'listen.stop' | translate">
          <ion-icon name="close-outline" aria-hidden="true" />
        </button>
      </div>
    }
  `,
  styles: `
    :host { position: fixed; inset-inline: 0; bottom: 0; z-index: 30; display: none; pointer-events: none; padding: 0 8px 6px; }
    :host(.shown) { display: block; }
    .bar { position: relative; pointer-events: auto; display: flex; align-items: center; gap: 4px; padding: 6px 6px 6px 8px; overflow: hidden;
      border-radius: 14px; background: var(--app-surface); border: 1px solid var(--app-border); box-shadow: 0 6px 18px rgb(0 0 0 / 0.18); }
    .progress { position: absolute; inset-inline-start: 0; top: 0; height: 2px; background: var(--ion-color-primary); transition: width 0.5s linear; }
    .open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; background: none; border: 0; padding: 0; color: inherit; text-align: start; font: inherit; }
    app-track-art { --art-size: 42px; --art-radius: 8px; }
    .text { display: flex; flex-direction: column; min-width: 0; }
    .text strong, .text small { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .text strong { font-size: 0.92rem; }
    .text small { color: var(--app-muted); font-size: 0.78rem; }
    .err { color: var(--ion-color-danger); }
    .live { font-size: 0.65rem; padding: 0 6px; border-radius: 999px; border: 1px solid var(--app-border); }
    .live.on { background: #c62828; border-color: #c62828; color: #fff; }
    .ctl { flex: 0 0 auto; width: 44px; height: 44px; display: grid; place-items: center; background: none; border: 0; border-radius: 50%; color: var(--ion-text-color); font-size: 24px; }
    .ctl.close { font-size: 22px; color: var(--app-muted); }
    .ctl ion-spinner { width: 22px; height: 22px; }
  `,
})
export class MiniPlayerComponent {
  readonly player = inject(AudioPlayerService);
  private readonly settings = inject(SettingsService);
  private readonly router = inject(Router);
  private readonly nav = inject(NavController);
  private readonly doc = inject(DOCUMENT);
  private readonly url = signal(this.router.url);
  /** Pixels from the bottom of the screen: above the tab bar or the page's own footer. */
  readonly bottom = signal(0);

  readonly rtl = computed(() => ['ar', 'ur', 'fa'].includes(this.settings.settings().language));
  readonly shown = computed(() => !!this.player.now() && !HIDDEN.test(this.url()));
  readonly progress = computed(() => {
    const d = this.player.duration();
    return d > 0 ? Math.min(100, (this.player.position() / d) * 100) : 0;
  });

  constructor() {
    // Recently played is recorded from here, so it works whichever page starts playback.
    void inject(PlaylistsService).load();
    const sub = this.router.events.subscribe((e) => {
      if (!(e instanceof NavigationEnd)) return;
      this.url.set(e.urlAfterRedirects);
      // Pages slide in: measure again once the new page and its footer are in place.
      for (const ms of [0, 120, 450]) setTimeout(() => this.measure(), ms);
    });
    const onResize = () => this.measure();
    window.addEventListener('resize', onResize);
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      window.removeEventListener('resize', onResize);
    });
    effect(() => {
      const shown = this.shown();
      // Content scrolls clear of the mini player (styles.scss, «has-mini-player»).
      this.doc.body.classList.toggle('has-mini-player', shown);
      if (shown) setTimeout(() => this.measure(), 0);
    });
  }

  /** The top of whatever is docked at the bottom of the visible page: a tab bar or a footer. */
  private measure(): void {
    const height = window.innerHeight;
    let bottom = 0;
    for (const el of Array.from(this.doc.querySelectorAll<HTMLElement>('ion-tab-bar, ion-footer'))) {
      if (el.closest('.ion-page-hidden, [aria-hidden="true"]') || el.closest('app-mini-player')) continue;
      const r = el.getBoundingClientRect();
      if (!r.height || r.bottom < height - 2 || r.top >= height) continue;
      bottom = Math.max(bottom, height - r.top);
    }
    this.bottom.set(Math.round(bottom));
  }

  openFull(): void {
    void this.nav.navigateForward('/player', { animated: true });
  }

  retry(): void {
    const now = this.player.now();
    if (now?.kind === 'radio') void this.player.playRadio(now.radio);
    else if (now?.kind === 'sura') void this.player.playSura(now.reciter, now.moshaf, now.sura);
    else if (now?.kind === 'tracks') void this.player.playAt(now.index);
  }
}
