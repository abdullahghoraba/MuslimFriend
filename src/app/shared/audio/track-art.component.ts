import { Component, computed, inject, input } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { LibraryService } from '../../core/audio/library.service';

const ICONS: Record<string, string> = {
  ibtihalat: 'moon-outline',
  recitations: 'book-outline',
  anasheed: 'mic-outline',
  kids: 'happy-outline',
  radio: 'radio-outline',
  quran: 'book-outline',
  liked: 'heart',
  playlist: 'list-outline',
  downloads: 'cloud-download-outline',
  recent: 'time-outline',
};
const GRADIENTS = [
  ['#1f6f5c', '#0e3b31'],
  ['#8a6d3b', '#4a3a1f'],
  ['#3f5f8a', '#1d2f49'],
  ['#7a4a6e', '#3d2337'],
  ['#5d7a3a', '#2f3e1d'],
  ['#9a5b3c', '#4d2d1e'],
  ['#2f6f7a', '#17383d'],
];

/**
 * A track's or a collection's artwork: a gradient tile with the section's icon and the first letter of the name,
 * decorative (the name is always written next to it).
 */
@Component({
  selector: 'app-track-art',
  imports: [IonIcon],
  host: { 'aria-hidden': 'true', '[style.--art-a]': 'colors()[0]', '[style.--art-b]': 'colors()[1]', '[class.round]': 'round()' },
  template: `
    <ion-icon [name]="icon()" />
    @if (letter()) { <span dir="auto">{{ letter() }}</span> }
  `,
  styles: `
    :host { position: relative; display: inline-grid; place-items: center; flex: 0 0 auto; overflow: hidden;
      width: var(--art-size, 48px); height: var(--art-size, 48px); border-radius: var(--art-radius, 10px);
      background: linear-gradient(135deg, var(--art-a), var(--art-b)); color: #fff; }
    :host(.round) { border-radius: 50%; }
    ion-icon { position: absolute; inset-inline-end: 8%; bottom: 8%; font-size: calc(var(--art-size, 48px) * 0.32); opacity: 0.55; }
    span { font: 700 calc(var(--art-size, 48px) * 0.42)/1 'Amiri', serif; text-shadow: 0 1px 3px rgb(0 0 0 / 0.35); }
  `,
})
export class TrackArtComponent {
  /** "reciter:<id>", "artist:<id>", a section id, "liked", "playlist"... */
  readonly art = input<string | undefined>('');
  /** Whose first letter shows. */
  readonly name = input<string>('');
  readonly round = input(false);
  private readonly library = inject(LibraryService);

  readonly kind = computed(() => {
    const art = this.art() ?? '';
    if (art.startsWith('reciter:')) return 'quran';
    if (art.startsWith('artist:')) return this.library.sectionOf(art.slice(7)) ?? 'anasheed';
    return art || 'quran';
  });
  readonly icon = computed(() => ICONS[this.kind()] ?? 'musical-notes-outline');
  readonly letter = computed(() => {
    // «السيد متولي» shows «س», not the «ا» of the article.
    const name = (this.name() ?? '').replace(/^(الشيخ|سورة)\s+/, '').trim().replace(/^ال(?=[^\s]{2})/, '');
    return Array.from(name)[0]?.toLocaleUpperCase() ?? '';
  });
  readonly colors = computed(() => {
    let hash = 0;
    for (const c of (this.art() ?? '') + this.name()) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0;
    if (this.kind() === 'liked') return ['#b0413e', '#5a1f1e'];
    return GRADIENTS[hash % GRADIENTS.length];
  });
}
