import { Component, computed, inject, input, output } from '@angular/core';
import { IonIcon, IonSpinner } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { AudioPlayerService } from '../../core/audio/audio-player.service';
import { Track, clock } from '../../core/audio/track';
import { TrackArtComponent } from './track-art.component';

/**
 * One track in a list: tap to play (streamed, or from the phone once downloaded), a download button that shows
 * progress and a check once saved, and the menu (play online, play next, like, add to a playlist...).
 */
@Component({
  selector: 'app-track-row',
  imports: [TranslatePipe, IonIcon, IonSpinner, TrackArtComponent],
  template: `
    @let t = track();
    <div class="row card" [class.on]="isOn()">
      <button type="button" class="open" (click)="play.emit()"
              [attr.aria-label]="((isOn() && player.playing() ? 'listen.pause' : 'listen.play') | translate) + ': ' + t.title">
        @if (showArt()) {
          <span class="art">
            <app-track-art [art]="t.art" [name]="t.artist || t.title" />
            @if (isOn()) { <span class="state" aria-hidden="true">@if (player.loading()) { <ion-spinner name="crescent" /> } @else { <ion-icon [name]="player.playing() ? 'pause' : 'play'" /> }</span> }
          </span>
        } @else {
          <span class="n" aria-hidden="true">
            @if (isOn() && player.loading()) { <ion-spinner name="crescent" /> }
            @else if (isOn()) { <ion-icon [name]="player.playing() ? 'pause' : 'play'" /> }
            @else { {{ number() }} }
          </span>
        }
        <span class="body">
          <strong dir="auto">{{ t.title }}</strong>
          <small dir="auto">
            @if (subtitle()) { {{ t.artist }} · }
            @if (t.duration) { {{ clock(t.duration) }} }
            @if (!player.isSaved(t) && !t.live) { <span class="online" [attr.aria-label]="'audio.streams' | translate"><ion-icon name="globe-outline" aria-hidden="true" /></span> }
          </small>
        </span>
      </button>
      @if (player.canDownload && !t.live) {
        @if (player.progressOf(t); as p) {
          <span class="side progress" role="status">{{ (p * 100).toFixed(0) }}%</span>
        } @else if (player.isSaved(t)) {
          <span class="side done" [attr.aria-label]="'audio.saved' | translate"><ion-icon name="checkmark-circle" aria-hidden="true" /></span>
        } @else {
          <button type="button" class="side" (click)="download.emit()" [attr.aria-label]="('listen.download' | translate) + ': ' + t.title">
            <ion-icon name="cloud-download-outline" aria-hidden="true" />
          </button>
        }
      }
      <button type="button" class="side" (click)="more.emit()" [attr.aria-label]="('audio.more' | translate) + ': ' + t.title">
        <ion-icon name="ellipsis-vertical" aria-hidden="true" />
      </button>
    </div>
  `,
  styles: `
    :host { display: block; }
    .card { border: 1px solid var(--app-border); border-radius: 14px; background: var(--app-surface); }
    .row { display: flex; align-items: center; gap: 2px; padding: 4px; margin: 0 0 6px; }
    .row.on { border-color: var(--ion-color-primary); }
    .open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding: 4px; background: none; border: 0; color: inherit; font: inherit; text-align: start; }
    .art { position: relative; display: inline-grid; flex: 0 0 auto; }
    app-track-art { --art-size: 44px; --art-radius: 8px; }
    .state { position: absolute; inset: 0; display: grid; place-items: center; background: rgb(0 0 0 / 0.45); border-radius: 8px; color: #fff; font-size: 20px; }
    .state ion-spinner { width: 20px; height: 20px; color: #fff; }
    .n { width: 32px; height: 32px; flex: 0 0 auto; display: grid; place-items: center; border-radius: 50%; background: var(--app-surface); color: var(--app-muted);
      font-size: 0.8rem; font-variant-numeric: tabular-nums; }
    .on .n { background: var(--ion-color-primary); color: var(--ion-color-primary-contrast); }
    .n ion-spinner { width: 18px; height: 18px; }
    .body { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .body strong { font-weight: 600; font-size: 0.95rem; line-height: 1.4; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    .body small { color: var(--app-muted); font-size: 0.78rem; }
    .online { opacity: 0.6; }
    .side { flex: 0 0 auto; width: 40px; height: 40px; display: grid; place-items: center; background: none; border: 0; border-radius: 50%; color: var(--app-muted); font-size: 21px; }
    .side.done { color: var(--ion-color-primary); }
    .side.progress { font-size: 0.75rem; font-variant-numeric: tabular-nums; color: var(--ion-color-primary); }
  `,
})
export class TrackRowComponent {
  readonly track = input.required<Track>();
  /** 1-based, shown when there is no artwork. */
  readonly number = input(0);
  readonly showArt = input(false);
  /** Shows the artist under the title (lists that mix artists). */
  readonly subtitle = input(false);
  readonly play = output<void>();
  readonly download = output<void>();
  readonly more = output<void>();
  readonly player = inject(AudioPlayerService);
  readonly clock = clock;
  readonly isOn = computed(() => this.player.current()?.id === this.track().id);
}
