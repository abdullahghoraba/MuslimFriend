import { Injectable, effect, inject } from '@angular/core';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { SettingsService } from './settings.service';

/**
 * Keeps the screen on while the Quran is read (the mushaf pages), as Quran apps do, unless the reader turned that
 * off («إبقاء الشاشة مضاءة أثناء القراءة», on by default). The phone may sleep again as soon as the page is left.
 */
@Injectable({ providedIn: 'root' })
export class ReadingScreenService {
  private readonly settings = inject(SettingsService);
  private reading = false;

  constructor() {
    // Turned on or off in Settings: takes effect at once.
    effect(() => {
      const on = this.settings.settings().keepScreenOn;
      if (this.reading) void this.apply(on);
    });
  }

  /** A Quran page is shown. */
  start(): void {
    this.reading = true;
    void this.apply(this.settings.settings().keepScreenOn);
  }

  /** The Quran page was left. */
  stop(): void {
    if (!this.reading) return;
    this.reading = false;
    void this.apply(false);
  }

  private async apply(on: boolean): Promise<void> {
    try {
      if (on) await KeepAwake.keepAwake();
      else await KeepAwake.allowSleep();
    } catch {
      /* Unsupported on the web. */
    }
  }
}
