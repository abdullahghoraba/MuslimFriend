import { Injectable, computed, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Preferences } from '@capacitor/preferences';
import { splitBook } from './tafsir-passages';
import { fetchRetry } from '../util/net';

export interface RemoteTafsir {
  /** quran.com API resource id (or IMPORTED_BASE + n for a tafsir imported from a file). */
  apiId: number;
  nameAr: string;
  nameEn: string;
  /** Language of the text (BCP 47 code, e.g. 'ar', 'en', 'ur'). */
  lang: string;
  /** Rough size of the full download, for the UI. */
  sizeMb: number;
  /** Set for a tafsir the user imported from a file on the device (never fetched from the network). */
  imported?: boolean;
  /** Credit line shown under the text for an imported tafsir. */
  source?: string;
  /** File name in assets/personal-tafsir/ when it came built into a personal build. */
  bundledFile?: string;
  /** How a built-in file was split when installed (see BUNDLED_REV); an older one is installed again. */
  rev?: number;
  /** Suras this (imported) tafsir has an introduction for («مقدمة», see TafsirLibraryService.intro). */
  introSuras?: number[];
  /** Where downloads come from: quran.com (default), the spa5k open dataset ([slug]), or a public-domain archive book ([archiveUrl]). */
  provider?: 'spa5k' | 'archive';
  slug?: string;
  archiveUrl?: string;
  /** A translation of the meanings (quran.com translation [remoteId]) rather than a tafsir. */
  kind?: 'translation';
  remoteId?: number;
  /** Translator, shown with the language name. */
  by?: string;
}

/** Local ids of translations: TRANSLATION_BASE + the quran.com translation id (their ids overlap tafsir ids). */
export const TRANSLATION_BASE = 800_000;
/**
 * One widely used translation of the meanings per app language, from quran.com. Downloaded per sura (about 1–2 MB
 * for the whole Quran) and kept offline like the tafsirs.
 */
export const REMOTE_TRANSLATIONS: RemoteTafsir[] = ([
  ['en', 20, 'Saheeh International'], ['ur', 54, 'Muhammad Junagarhi'], ['fa', 135, 'IslamHouse.com'], ['tr', 77, 'Diyanet İşleri'],
  ['id', 134, 'King Fahad Quran Complex'], ['ms', 39, 'Abdullah Muhammad Basmeih'], ['bn', 161, 'Taisirul Quran'], ['hi', 122, 'Azizul Haque al-Umari'],
  ['fr', 31, 'Muhammad Hamidullah'], ['es', 83, 'Isa Garcia'], ['de', 27, 'Bubenheim & Nadeem'], ['ru', 45, 'Elmir Kuliev'],
  ['pt', 43, 'Samir El-Hayek'], ['zh', 56, 'Ma Jian'], ['sw', 49, 'Ali Muhsin Al-Barwani'], ['ha', 32, 'Abubakar Gumi'], ['uz', 55, 'Muhammad Sodiq Muhammad Yusuf'],
] as const).map(([lang, id, by]) => ({
  apiId: TRANSLATION_BASE + id, remoteId: id, kind: 'translation' as const, lang, by, nameAr: by, nameEn: by, sizeMb: 2,
}));

/** A tafsir's name in the UI language, or for a translation its language and translator ("Français — Muhammad Hamidullah"). */
export function tafsirName(t: RemoteTafsir, uiLang: string): string {
  if (t.kind === 'translation') {
    let language = t.lang;
    try {
      language = new Intl.DisplayNames([uiLang], { type: 'language' }).of(t.lang) ?? t.lang;
    } catch {
      /* keep the code */
    }
    return `${language} — ${t.by}`;
  }
  return uiLang === 'ar' ? t.nameAr : t.nameEn;
}

/** The translation in [lang], or the English one (for Arabic and any language without one). */
export function translationFor(lang: string): RemoteTafsir {
  return REMOTE_TRANSLATIONS.find((t) => t.lang === lang) ?? REMOTE_TRANSLATIONS[0];
}

/** Ids of imported tafsirs start here, well away from quran.com resource ids. */
export const IMPORTED_BASE = 900_000;
const IMPORTED_KEY = 'importedTafsirs';
/** quran.com ids that were offered before and later removed. */
const REMOVED_TAFSIRS = [157];
/** Built-in personal tafsirs the user deleted; they are not reinstalled. */
const DISMISSED_KEY = 'dismissedBundledTafsirs';
/** 2: passage tafsirs (في ظلال القرآن) are split per ayah. 3: each sura's introduction is kept apart. */
const BUNDLED_REV = 3;

/**
 * File format for «استيراد تفسير من ملف» (JSON):
 * { "type": "al-uns-billah-tafsir" (or the older "muslim-friend-tafsir"), "name": "…", "nameEn": "…", "author": "…", "lang": "ar", "source": "…",
 *   "ayahs": { "1:1": "text", "1:2": "text", … } }
 * A bare { "1:1": "text" | { "text": "…" } } map (e.g. a QUL tafsir JSON) is accepted too. Values that are
 * another verse key ("2:5") or empty mean "explained together with an earlier verse".
 */
export interface ParsedTafsir {
  nameAr: string;
  nameEn: string;
  lang: 'ar' | 'en' | 'ur';
  source: string;
  /** suras[s - 1][a - 1] = text ('' = covered by an earlier verse). */
  suras: string[][];
  /** intros[s - 1] = the sura's introduction («مقدمة»), '' when the book has none. */
  intros: string[];
  filled: number;
}

const TAFSIR_TYPES = ['al-uns-billah-tafsir', 'muslim-friend-tafsir'];

export function parseTafsirFile(raw: string, ayahCounts: number[], fileName = ''): ParsedTafsir {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error('not-json');
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('bad-format');
  const o = json as Record<string, unknown>;
  const ayahs = (TAFSIR_TYPES.includes(o['type'] as string) ? o['ayahs'] : o) as Record<string, unknown> | undefined;
  if (!ayahs || typeof ayahs !== 'object') throw new Error('bad-format');
  const suras = ayahCounts.map((n) => Array.from({ length: n }, () => ''));
  let filled = 0;
  for (const [key, value] of Object.entries(ayahs)) {
    const m = /^(\d{1,3}):(\d{1,3})$/.exec(key);
    if (!m) continue;
    const s = +m[1];
    const a = +m[2];
    if (s < 1 || s > ayahCounts.length || a < 1 || a > ayahCounts[s - 1]) continue;
    const text = typeof value === 'string' ? value : (value as { text?: unknown } | null)?.text;
    if (typeof text !== 'string' || /^\s*\d{1,3}:\d{1,3}\s*$/.test(text)) continue;
    const clean = cleanHtml(text);
    if (!clean) continue;
    suras[s - 1][a - 1] = clean;
    filled++;
  }
  if (!filled) throw new Error('empty');
  // A passage ("[سورة البقرة (2) : الآيات 1 الى 29]" + its ayat + commentary) is spread over its ayat, and each
  // sura's introduction is kept apart.
  const book = splitBook(suras);
  filled = book.suras.reduce((n, list) => n + list.filter(Boolean).length, 0);
  const str = (k: string) => (typeof o[k] === 'string' ? (o[k] as string).trim() : '');
  const base = fileName.replace(/\.[^.]+$/, '') || 'Tafsir';
  const name = str('name') || base;
  const lang = (['ar', 'en', 'ur'] as const).find((l) => l === str('lang')) ?? 'ar';
  const author = str('author');
  return {
    nameAr: author ? `${name} - ${author}` : name,
    nameEn: str('nameEn') || name,
    lang,
    source: str('source'),
    suras: book.suras,
    intros: book.intros,
    filled,
  };
}

/** Extra tafsirs downloadable from the public quran.com API and kept offline afterwards. */
export const REMOTE_TAFSIRS: RemoteTafsir[] = [
  { apiId: 14, nameAr: 'تفسير ابن كثير', nameEn: 'Tafsir Ibn Kathir', lang: 'ar', sizeMb: 22 },
  { apiId: 91, nameAr: 'تفسير السعدي', nameEn: "Tafsir al-Sa'di", lang: 'ar', sizeMb: 6 },
  { apiId: 15, nameAr: 'تفسير الطبري', nameEn: 'Tafsir al-Tabari', lang: 'ar', sizeMb: 60 },
  { apiId: 90, nameAr: 'تفسير القرطبي', nameEn: 'Tafsir al-Qurtubi', lang: 'ar', sizeMb: 35 },
  { apiId: 94, nameAr: 'تفسير البغوي', nameEn: 'Tafsir al-Baghawi', lang: 'ar', sizeMb: 12 },
  { apiId: 169, nameAr: 'ابن كثير المختصر (إنجليزي)', nameEn: 'Ibn Kathir Abridged (English)', lang: 'en', sizeMb: 20 },
  { apiId: 168, nameAr: 'معارف القرآن (إنجليزي)', nameEn: "Ma'arif al-Qur'an (English)", lang: 'en', sizeMb: 30 },
  { apiId: 817, nameAr: 'تذكير القرآن (إنجليزي)', nameEn: 'Tazkirul Quran (English)', lang: 'en', sizeMb: 6 },
  // Classical tafsirs (public domain) and openly licensed ones, from the spa5k/tafsir_api open dataset (QUL data).
  // Ids are fixed: they name the offline folder on the phone.
  ...spa5k(700_001, 'ar-tafseer-tahrir-al-tanwir', 'التحرير والتنوير - ابن عاشور', 'Al-Tahrir wa al-Tanwir (Ibn Ashur)', 80),
  ...spa5k(700_002, 'tafsir-al-razi', 'مفاتيح الغيب (التفسير الكبير) - الرازي', 'Mafatih al-Ghayb (al-Razi)', 96),
  ...spa5k(700_003, 'tafsir-al-alusi', 'روح المعاني - الألوسي', "Ruh al-Ma'ani (al-Alusi)", 57),
  {
    apiId: 700_032,
    nameAr: 'البحر المديد - ابن عجيبة',
    nameEn: 'Al-Bahr al-Madid (Ibn Ajibah)',
    lang: 'ar',
    sizeMb: 9,
    provider: 'archive',
    archiveUrl:
      'https://archive.org/download/1036Htm/' +
      '1036%20%D9%83%D8%AA%D8%A7%D8%A8%20%D8%B5%D9%8A%D8%BA%D8%A9%20%D9%88%D9%8A%D8%A8%20%D8%A7%D8%AA%D8%B4%20%D8%AA%D9%8A%20%D8%A7%D9%85%20%20%20%20%20htm%20%20%D8%A7%D9%84%D8%A8%D8%AD%D8%B1%20%D8%A7%D9%84%D9%85%D8%AF%D9%8A%D8%AF%20%D9%81%D9%8A%20%D8%AA%D9%81%D8%B3%D9%8A%D8%B1%20%D8%A7%D9%84%D9%82%D8%B1%D8%A2%D9%86%20%D8%A7%D9%84%D9%85%D8%AC%D9%8A%D8%AF.zip/' +
      '%D8%A7%D9%84%D8%A8%D8%AD%D8%B1%20%D8%A7%D9%84%D9%85%D8%AF%D9%8A%D8%AF%20%D9%81%D9%8A%20%D8%AA%D9%81%D8%B3%D9%8A%D8%B1%20%D8%A7%D9%84%D9%82%D8%B1%D8%A2%D9%86%20%D8%A7%D9%84%D9%85%D8%AC%D9%8A%D8%AF/' +
      '%D8%A7%D9%84%D8%A8%D8%AD%D8%B1%20%D8%A7%D9%84%D9%85%D8%AF%D9%8A%D8%AF%20%D9%81%D9%8A%20%D8%AA%D9%81%D8%B3%D9%8A%D8%B1%20%D8%A7%D9%84%D9%82%D8%B1%D8%A2%D9%86%20%D8%A7%D9%84%D9%85%D8%AC%D9%8A%D8%AF.htm',
  },
  ...spa5k(700_004, 'al-kashshaf-al-zamakhshari', 'الكشاف - الزمخشري', 'Al-Kashshaf (al-Zamakhshari)', 29),
  ...spa5k(700_005, 'tafsir-al-baydawi', 'أنوار التنزيل - البيضاوي', 'Anwar al-Tanzil (al-Baydawi)', 9),
  ...spa5k(700_006, 'tafsir-al-nasafi', 'مدارك التنزيل - النسفي', 'Madarik al-Tanzil (al-Nasafi)', 8),
  ...spa5k(700_007, 'fath-al-qadir-al-shawkani', 'فتح القدير - الشوكاني', 'Fath al-Qadir (al-Shawkani)', 180),
  ...spa5k(700_008, 'tafsir-ibn-juzay', 'التسهيل لعلوم التنزيل - ابن جزي', 'Al-Tashil (Ibn Juzay)', 9),
  ...spa5k(700_009, 'al-muharrar-al-wajiz-ibn-atiyyah', 'المحرر الوجيز - ابن عطية', 'Al-Muharrar al-Wajiz (Ibn Atiyyah)', 65),
  ...spa5k(700_010, 'al-bahr-al-muhit', 'البحر المحيط - أبو حيان', 'Al-Bahr al-Muhit (Abu Hayyan)', 173),
  ...spa5k(700_011, 'tafsir-ibn-al-jawzi', 'زاد المسير - ابن الجوزي', 'Zad al-Masir (Ibn al-Jawzi)', 47),
  ...spa5k(700_012, 'al-durr-al-manthur', 'الدر المنثور - السيوطي', 'Al-Durr al-Manthur (al-Suyuti)', 62),
  ...spa5k(700_013, 'tafsir-ibn-abi-hatim', 'تفسير ابن أبي حاتم', 'Tafsir Ibn Abi Hatim', 11),
  ...spa5k(700_014, 'tafsir-abi-al-su-ood', 'إرشاد العقل السليم - أبو السعود', "Irshad al-'Aql al-Salim (Abu al-Su'ud)", 17),
  ...spa5k(700_015, 'tafsir-al-mawardi', 'النكت والعيون - الماوردي', "Al-Nukat wa al-'Uyun (al-Mawardi)", 31),
  ...spa5k(700_016, 'tafsir-al-samarqandi', 'بحر العلوم - السمرقندي', "Bahr al-'Ulum (al-Samarqandi)", 31),
  ...spa5k(700_017, 'tafsir-al-sam-ani', 'تفسير السمعاني', "Tafsir al-Sam'ani", 8),
  ...spa5k(700_018, 'al-wajiz-wahidi', 'الوجيز - الواحدي', 'Al-Wajiz (al-Wahidi)', 1),
  ...spa5k(700_019, 'al-basit', 'البسيط - الواحدي', 'Al-Basit (al-Wahidi)', 30),
  ...spa5k(700_020, 'nazam-al-durar-al-biqa-i', 'نظم الدرر - البقاعي', "Nazm al-Durar (al-Biqa'i)", 28),
  ...spa5k(700_021, 'mahasin-al-ta-wil-al-qasimi', 'محاسن التأويل - القاسمي', "Mahasin al-Ta'wil (al-Qasimi)", 35),
  ...spa5k(700_022, 'tafsir-ibn-abi-zamanin', 'تفسير ابن أبي زمنين', 'Tafsir Ibn Abi Zamanin', 3),
  ...spa5k(700_023, 'tafsir-makhi', 'الهداية إلى بلوغ النهاية - مكي بن أبي طالب', 'Al-Hidayah (Makki ibn Abi Talib)', 61),
  ...spa5k(700_024, 'al-lubab-fi-ulum-al-kitab', 'اللباب في علوم الكتاب - ابن عادل', "Al-Lubab (Ibn 'Adil)", 134),
  ...spa5k(700_025, 'jamia-al-bayan-aliji', 'جامع البيان - الإيجي', "Jami' al-Bayan (al-Iji)", 43),
  ...spa5k(700_026, 'fath-al-bayan-li-al-qanuji', 'فتح البيان - القنوجي', 'Fath al-Bayan (al-Qanuji)', 16),
  ...spa5k(700_027, 'tafsir-ibn-al-qayyim', 'تفسير ابن القيم', 'Tafsir Ibn al-Qayyim', 30),
  ...spa5k(700_028, 'adwa-al-bayan', 'أضواء البيان - الشنقيطي', "Adwa' al-Bayan (al-Shanqiti)", 17),
  ...spa5k(700_029, 'al-dur-al-masun-lil-samin-al-halabi', 'الدر المصون - السمين الحلبي', 'Al-Durr al-Masun (al-Samin al-Halabi)', 14),
  ...spa5k(700_030, 'ar-tafseer-tanwir-al-miqbas', 'تنوير المقباس من تفسير ابن عباس', 'Tanwir al-Miqbas', 29),
  ...spa5k(700_031, 'ar-tafsir-al-jami-al-wajiz', 'الجامع الوجيز - د. أيمن العامر (CC BY-ND)', "Al-Jami' al-Wajiz (CC BY-ND 4.0)", 10),
];

/** [list] with [extra] put in before its last item (tafsirs built into a personal copy sit there, not on top). */
export function beforeLast<T>(list: readonly T[], extra: readonly T[]): T[] {
  return list.length ? [...list.slice(0, -1), ...extra, list[list.length - 1]] : [...extra];
}

/** A tafsir served as static per-sura JSON files by the open spa5k/tafsir_api dataset. */
function spa5k(apiId: number, slug: string, nameAr: string, nameEn: string, sizeMb: number): RemoteTafsir[] {
  return [{ apiId, slug, nameAr, nameEn, lang: 'ar', sizeMb, provider: 'spa5k' }];
}
const SPA5K_URLS = [
  'https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir',
  // jsDelivr refuses some very large files; GitHub serves them (with CORS).
  'https://raw.githubusercontent.com/spa5k/tafsir_api/main/tafsir',
];

const API = 'https://api.quran.com/api/v4';
const AYAH_COUNTS_URL = 'assets/quran/meta.json';
const QURAN_TEXT_URL = 'assets/quran/text.json';

interface SuraCountMeta {
  start: number;
  ayas: number;
}

interface ApiPage {
  tafsirs: { verse_key: string; text: string }[];
  pagination?: { next_page: number | null };
}

/**
 * Downloadable tafsir library. Every sura fetched — by "Download all" or simply by reading it while
 * online — is saved to the app's private storage, so it is available offline from then on.
 * The browser dev build keeps an in-memory cache only.
 */
@Injectable({ providedIn: 'root' })
export class TafsirLibraryService {
  private readonly memory = new Map<string, string[]>();
  /** Sura introductions per tafsir (see intro). */
  private readonly introMemory = new Map<number, string[]>();
  private readonly archiveLoads = new Map<number, Promise<string[][]>>();
  private suraMeta?: SuraCountMeta[];
  private quranTexts?: string[];
  private cancel = false;

  /** Download progress for the whole-tafsir download. */
  readonly progress = signal<{ apiId: number; done: number; total: number } | null>(null);
  /** Number of suras stored offline per tafsir (refreshed by refreshCounts). */
  readonly offlineCounts = signal<Record<number, number>>({});
  /** Tafsirs the user imported from files on the device. */
  readonly imported = signal<RemoteTafsir[]>([]);
  /** Every non-bundled tafsir: those imported from files, the downloadable tafsirs (with those built into a personal copy before the last), then translations. */
  readonly all = computed(() => {
    const imported = this.imported();
    return [...imported.filter((t) => !t.bundledFile), ...beforeLast(REMOTE_TAFSIRS, imported.filter((t) => t.bundledFile)), ...REMOTE_TRANSLATIONS];
  });
  private importedLoaded?: Promise<void>;

  find(apiId: number): RemoteTafsir | undefined {
    return this.all().find((t) => t.apiId === apiId);
  }

  loadImported(): Promise<void> {
    return (this.importedLoaded ??= (async () => {
      const { value } = await Preferences.get({ key: IMPORTED_KEY });
      try {
        const list = value ? (JSON.parse(value) as RemoteTafsir[]) : [];
        this.imported.set(list.filter((t) => t && typeof t.apiId === 'number' && t.apiId >= IMPORTED_BASE).map((t) => ({ ...t, imported: true })));
      } catch {
        /* keep empty */
      }
      await this.installBundled();
      // Tafsirs removed from the library: free the space of any old download (157 = Fi Zilal, Urdu).
      if (Capacitor.isNativePlatform()) {
        for (const id of REMOVED_TAFSIRS) await Filesystem.rmdir({ path: `tafsir/${id}`, directory: Directory.Data, recursive: true }).catch(() => {});
      }
    })());
  }

  /** Imports a tafsir file (see parseTafsirFile) and stores it offline. Returns the new entry. */
  async importFile(file: File): Promise<RemoteTafsir> {
    await this.loadImported();
    const entry = await this.store(await file.text(), file.name, file.size);
    await this.refreshCounts();
    return entry;
  }

  /**
   * Personal debug builds can carry tafsir files in assets/personal-tafsir/ (see scripts/personal-tafsir.mjs).
   * They are installed once, on first start, so they work offline with nothing to download.
   */
  private async installBundled(): Promise<void> {
    let index: { file: string; name: string; nameAr?: string; nameEn?: string; source?: string }[];
    try {
      const res = await fetch('assets/personal-tafsir/index.json');
      if (!res.ok) return;
      index = await res.json();
    } catch {
      return;
    }
    const { value } = await Preferences.get({ key: DISMISSED_KEY });
    const dismissed: string[] = value ? JSON.parse(value) : [];
    for (const item of index) {
      const installed = this.imported().find((t) => t.bundledFile === item.file);
      if (dismissed.includes(item.file)) continue;
      if (installed && (installed.rev ?? 1) >= BUNDLED_REV) {
        // Installed already: only its names follow the file's (renamed without installing it again).
        const names = { nameAr: item.nameAr ?? installed.nameAr, nameEn: item.nameEn ?? installed.nameEn, source: item.source ?? installed.source };
        if (names.nameAr !== installed.nameAr || names.nameEn !== installed.nameEn || names.source !== installed.source) {
          await this.saveImported(this.imported().map((t) => (t.apiId === installed.apiId ? { ...t, ...names } : t)));
        }
        continue;
      }
      try {
        const res = await fetch('assets/personal-tafsir/' + encodeURIComponent(item.file));
        if (!res.ok) continue;
        const raw = await res.text();
        // Installed by an older build: written again in place, so the reader's choice of tafsir still holds.
        await this.store(raw, item.file, raw.length, item.file, installed?.apiId);
      } catch (e) {
        console.warn('[tafsir] bundled install failed', item.file, e);
      }
    }
  }

  private async store(raw: string, fileName: string, size: number, bundledFile?: string, replaceId?: number): Promise<RemoteTafsir> {
    const parsed = parseTafsirFile(raw, await this.counts(), fileName);
    const apiId = replaceId ?? Math.max(IMPORTED_BASE, ...this.imported().map((t) => t.apiId)) + 1;
    const native = Capacitor.isNativePlatform();
    for (let s = 1; s <= parsed.suras.length; s++) {
      if (!native) this.memory.set(`${apiId}/${s}`, parsed.suras[s - 1]);
      await this.writeFile(apiId, s, parsed.suras[s - 1]);
    }
    const introSuras = parsed.intros.flatMap((t, i) => (t ? [i + 1] : []));
    this.introMemory.delete(apiId);
    if (introSuras.length) {
      if (native) await Filesystem.writeFile({ path: this.introPath(apiId), data: JSON.stringify(parsed.intros), directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
      else this.introMemory.set(apiId, parsed.intros);
    }
    const entry: RemoteTafsir = {
      apiId, nameAr: parsed.nameAr, nameEn: parsed.nameEn, lang: parsed.lang, source: parsed.source,
      sizeMb: Math.max(1, Math.round(size / 1_000_000)), imported: true, ...(bundledFile ? { bundledFile, rev: BUNDLED_REV } : {}),
      ...(introSuras.length ? { introSuras } : {}),
    };
    await this.saveImported([...this.imported().filter((t) => t.apiId !== apiId), entry]);
    return entry;
  }

  private async saveImported(list: RemoteTafsir[]): Promise<void> {
    this.imported.set(list);
    await Preferences.set({ key: IMPORTED_KEY, value: JSON.stringify(list) });
  }

  /** Tafsir for one ayah. Uses the offline copy, or fetches (and saves) the sura when online. */
  async ayah(apiId: number, sura: number, aya: number): Promise<{ text: string; covered: boolean }> {
    const list = await this.sura(apiId, sura);
    if (!list) throw new Error('offline');
    let text = list[aya - 1] ?? '';
    // Some tafsirs explain several ayat together; show the explanation that covers this ayah.
    let i = aya - 1;
    while (!text && i > 0) text = list[--i] ?? '';
    return { text, covered: i !== aya - 1 };
  }

  /** Returns the sura's ayat (cached → offline file → network). Null when offline and not downloaded. */
  async sura(apiId: number, sura: number): Promise<string[] | null> {
    const key = `${apiId}/${sura}`;
    const cached = this.memory.get(key);
    if (cached) return cached;
    const offline = await this.readFile(apiId, sura);
    if (offline) {
      this.memory.set(key, offline);
      return offline;
    }
    // Imported tafsirs exist only on the device.
    if (apiId >= IMPORTED_BASE) return null;
    try {
      const info = this.find(apiId);
      if (info?.provider === 'archive' && info.archiveUrl) {
        const allSuras = await this.loadArchiveBook(info);
        const native = Capacitor.isNativePlatform();
        const result = allSuras[sura - 1] ?? [];
        this.memory.set(key, result);
        for (let s = 1; s <= allSuras.length; s++) {
          if (!native) this.memory.set(`${apiId}/${s}`, allSuras[s - 1]);
          else await this.writeFile(apiId, s, allSuras[s - 1]);
        }
        return result;
      }
      const fetched = await this.fetchSura(apiId, sura);
      this.memory.set(key, fetched);
      await this.writeFile(apiId, sura, fetched);
      return fetched;
    } catch {
      return null;
    }
  }

  async isSuraOffline(apiId: number, sura: number): Promise<boolean> {
    return this.memory.has(`${apiId}/${sura}`) || !!(await this.readFile(apiId, sura));
  }

  /** Downloads all 114 suras (skips ones already saved). Returns false if cancelled or failed. */
  async downloadAll(apiId: number): Promise<boolean> {
    this.cancel = false;
    this.progress.set({ apiId, done: 0, total: 114 });
    try {
      const info = this.find(apiId);
      if (info?.provider === 'archive' && info.archiveUrl) {
        const allSuras = await this.loadArchiveBook(info);
        const native = Capacitor.isNativePlatform();
        for (let sura = 1; sura <= 114; sura++) {
          if (this.cancel) return false;
          if (!native) this.memory.set(`${apiId}/${sura}`, allSuras[sura - 1]);
          else if (!(await this.readFile(apiId, sura))) await this.writeFile(apiId, sura, allSuras[sura - 1]);
          this.progress.set({ apiId, done: sura, total: 114 });
        }
        return true;
      }
      for (let sura = 1; sura <= 114; sura++) {
        if (this.cancel) return false;
        if (!(await this.readFile(apiId, sura))) {
          const list = await this.fetchSura(apiId, sura);
          await this.writeFile(apiId, sura, list);
        }
        this.progress.set({ apiId, done: sura, total: 114 });
      }
      return true;
    } catch {
      return false;
    } finally {
      this.progress.set(null);
      await this.refreshCounts();
    }
  }

  cancelDownload(): void {
    this.cancel = true;
  }

  /** Tafsirs with an introduction («مقدمة») for [sura]. */
  introSources(sura: number): RemoteTafsir[] {
    return this.imported().filter((t) => t.introSuras?.includes(sura));
  }

  /** The introduction of [sura] in tafsir [apiId], '' when it has none. */
  async intro(apiId: number, sura: number): Promise<string> {
    let list = this.introMemory.get(apiId);
    if (!list && Capacitor.isNativePlatform()) {
      try {
        const { data } = await Filesystem.readFile({ path: this.introPath(apiId), directory: Directory.Data, encoding: Encoding.UTF8 });
        list = JSON.parse(typeof data === 'string' ? data : await data.text()) as string[];
        this.introMemory.set(apiId, list);
      } catch {
        return '';
      }
    }
    return list?.[sura - 1] ?? '';
  }

  async remove(apiId: number): Promise<void> {
    for (const key of [...this.memory.keys()]) if (key.startsWith(`${apiId}/`)) this.memory.delete(key);
    this.introMemory.delete(apiId);
    if (Capacitor.isNativePlatform()) {
      await Filesystem.rmdir({ path: `tafsir/${apiId}`, directory: Directory.Data, recursive: true }).catch(() => {});
      await Filesystem.deleteFile({ path: this.introPath(apiId), directory: Directory.Data }).catch(() => {});
    }
    const bundled = this.imported().find((t) => t.apiId === apiId)?.bundledFile;
    if (bundled) {
      const { value } = await Preferences.get({ key: DISMISSED_KEY });
      await Preferences.set({ key: DISMISSED_KEY, value: JSON.stringify([...(value ? JSON.parse(value) : []), bundled]) });
    }
    if (apiId >= IMPORTED_BASE) await this.saveImported(this.imported().filter((t) => t.apiId !== apiId));
    await this.refreshCounts();
  }

  async refreshCounts(): Promise<void> {
    await this.loadImported();
    const counts: Record<number, number> = {};
    for (const t of this.all()) {
      counts[t.apiId] = Capacitor.isNativePlatform()
        ? await Filesystem.readdir({ path: `tafsir/${t.apiId}`, directory: Directory.Data }).then((r) => r.files.length, () => 0)
        : [...this.memory.keys()].filter((k) => k.startsWith(`${t.apiId}/`)).length;
    }
    this.offlineCounts.set(counts);
  }

  private async fetchSura(apiId: number, sura: number): Promise<string[]> {
    const ayas = (await this.counts())[sura - 1];
    const info = this.find(apiId);
    if (info?.provider === 'spa5k' && info.slug) return this.fetchSpa5k(info.slug, sura, ayas);
    if (info?.kind === 'translation') return this.fetchTranslation(info.remoteId!, sura, ayas);
    const out: string[] = Array.from({ length: ayas }, () => '');
    let page: number | null = 1;
    while (page) {
      const res = await fetchRetry(`${API}/tafsirs/${apiId}/by_chapter/${sura}?per_page=50&page=${page}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as ApiPage;
      for (const t of body.tafsirs) {
        const aya = Number(t.verse_key.split(':')[1]);
        if (aya >= 1 && aya <= ayas) out[aya - 1] = cleanHtml(t.text);
      }
      page = body.pagination?.next_page ?? null;
    }
    return out;
  }

  private async fetchTranslation(id: number, sura: number, ayas: number): Promise<string[]> {
    const res = await fetchRetry(`${API}/quran/translations/${id}?chapter_number=${sura}&fields=verse_key`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { translations: { verse_key: string; text: string }[] };
    const out: string[] = Array.from({ length: ayas }, () => '');
    for (const t of body.translations) {
      const aya = Number(t.verse_key?.split(':')[1]);
      // Footnote markers (<sup foot_note=…>1</sup>) point to notes this app doesn't show.
      if (aya >= 1 && aya <= ayas) out[aya - 1] = cleanHtml(t.text.replace(/<sup[^>]*>.*?<\/sup>/g, ''));
    }
    return out;
  }

  private async fetchSpa5k(slug: string, sura: number, ayas: number): Promise<string[]> {
    let lastError: unknown;
    for (const base of SPA5K_URLS) {
      try {
        const res = await fetchRetry(`${base}/${slug}/${sura}.json`, {}, { tries: 2 });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return spa5kToAyat((await res.json()) as { ayah: number; text: string }[], ayas);
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError;
  }

  private loadArchiveBook(info: RemoteTafsir): Promise<string[][]> {
    let pending = this.archiveLoads.get(info.apiId);
    if (!pending) {
      pending = (async () => {
        const res = await fetchRetry(info.archiveUrl!, {}, { timeoutMs: 0 });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const html = new TextDecoder('windows-1256').decode(buf);
        const [meta, texts] = await Promise.all([this.surasMeta(), this.texts()]);
        return parseShamelaAjibahHtml(html, meta, texts);
      })().finally(() => {
        this.archiveLoads.delete(info.apiId);
      });
      this.archiveLoads.set(info.apiId, pending);
    }
    return pending;
  }

  private async surasMeta(): Promise<SuraCountMeta[]> {
    if (!this.suraMeta) {
      const meta = (await (await fetch(AYAH_COUNTS_URL)).json()) as { suras: SuraCountMeta[] };
      this.suraMeta = meta.suras;
    }
    return this.suraMeta;
  }

  private async texts(): Promise<string[]> {
    if (!this.quranTexts) {
      this.quranTexts = (await (await fetch(QURAN_TEXT_URL)).json()) as string[];
    }
    return this.quranTexts;
  }

  private async counts(): Promise<number[]> {
    return (await this.surasMeta()).map((s) => s.ayas);
  }

  /** Kept outside tafsir/<id>/ so that folder still holds one file per sura (offlineCounts). */
  private introPath(apiId: number): string {
    return `tafsir-intro/${apiId}.json`;
  }

  private path(apiId: number, sura: number): string {
    return `tafsir/${apiId}/${String(sura).padStart(3, '0')}.json`;
  }

  private async readFile(apiId: number, sura: number): Promise<string[] | null> {
    if (!Capacitor.isNativePlatform()) return null;
    try {
      const { data } = await Filesystem.readFile({ path: this.path(apiId, sura), directory: Directory.Data, encoding: Encoding.UTF8 });
      return JSON.parse(typeof data === 'string' ? data : await data.text()) as string[];
    } catch {
      return null;
    }
  }

  private async writeFile(apiId: number, sura: number, list: string[]): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    await Filesystem.writeFile({
      path: this.path(apiId, sura),
      data: JSON.stringify(list),
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      recursive: true,
    });
  }
}

/**
 * spa5k files list every ayah; a passage explained once is repeated on each of its ayat.
 * Keep it on the first ayah only ('' after it), so the reader shows it once and storage stays small.
 */
export function spa5kToAyat(entries: { ayah: number; text: string }[], ayas: number): string[] {
  const out: string[] = Array.from({ length: ayas }, () => '');
  let previous = '';
  for (const e of [...entries].sort((a, b) => a.ayah - b.ayah)) {
    if (!(e.ayah >= 1 && e.ayah <= ayas) || typeof e.text !== 'string') continue;
    // Printed-edition page markers ("صفحة ١٣٧", "(p-٣٦٩)") mean nothing on a phone.
    const text = cleanHtml(e.text)
      .replace(/^\s*صفحة\s*[٠-٩0-9]+\s*$/gm, '')
      .replace(/\(p-[٠-٩0-9]+\)/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    out[e.ayah - 1] = text && text !== previous ? text : '';
    if (text) previous = text;
  }
  return out;
}

/** The API returns light HTML (spans, <p>, <br>); keep the text and paragraph breaks only. */
export function cleanHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normForMatch(s: string): string {
  return s
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanShamela(html: string): string {
  return cleanHtml(html)
    // Shamela printed volume/page markers like "(1/52)" or "(7/266)".
    .replace(/\(\d+\/\d+\)/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Parses the public-domain Shamela HTML edition of Al-Bahr al-Madid (Ibn Ajibah, archive.org/details/1036Htm):
 * Suras 1–54 carry explicit "[سورة … (S) : …]" ayah markers; Suras 55–114 carry per-sura headings and are
 * aligned monotonically to ayat by their "{…}" Quran quotations against [quranTexts].
 */
export function parseShamelaAjibahHtml(
  html: string,
  surasMeta: readonly SuraCountMeta[],
  quranTexts: readonly string[],
): string[][] {
  const suras = surasMeta.map((s) => Array.from({ length: s.ayas }, () => ''));
  const last54 = html.lastIndexOf('(54)');
  const tailStart = last54 >= 0 ? html.indexOf('<hr', last54) : -1;
  const part1Text = cleanShamela(tailStart >= 0 ? html.slice(0, tailStart) : html);

  const markerRe = /\[سورة\s+[^\]]*?\((\d{1,3})\)\s*:\s*([^\]]+)\]/g;
  const hits = [...part1Text.matchAll(markerRe)];
  for (let i = 0; i < hits.length; i++) {
    const m = hits[i];
    const s = Number(m[1]);
    const ayaMatch = /(\d{1,3})/.exec(m[2]);
    if (!ayaMatch || s < 1 || s > surasMeta.length) continue;
    const a = Number(ayaMatch[1]);
    if (a < 1 || a > surasMeta[s - 1].ayas) continue;
    const start = m.index! + m[0].length;
    const end = i + 1 < hits.length ? hits[i + 1].index! : part1Text.length;
    const body = part1Text.slice(start, end).trim();
    if (!body) continue;
    suras[s - 1][a - 1] = suras[s - 1][a - 1] ? `${suras[s - 1][a - 1]}\n\n${body}` : body;
  }

  if (tailStart < 0) return suras;
  const tailHtml = html.slice(tailStart);
  const headRe = /(?:<hr[^>]*><p>|<br><br>)(سورة\s+[^<\n]{2,30})<br>/gi;
  const heads = [...tailHtml.matchAll(headRe)];

  for (let idx = 0; idx < heads.length && 55 + idx <= surasMeta.length; idx++) {
    const s = 55 + idx;
    const sMeta = surasMeta[s - 1];
    const bodyStart = heads[idx].index! + heads[idx][0].length;
    const bodyEnd = idx + 1 < heads.length ? heads[idx + 1].index! : tailHtml.length;
    const bodyText = cleanShamela(tailHtml.slice(bodyStart, bodyEnd));
    if (!bodyText) continue;

    const ayahVariants = Array.from({ length: sMeta.ayas }, (_, a) => {
      const raw = quranTexts[sMeta.start + a] ?? '';
      const stripped = a === 0 && s !== 1 && s !== 9
        ? raw.replace(/^بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ\s*/, '')
        : raw;
      // Uthmani script writes dagger alif (ـٰ) for words like الإِنسَـٰن (الإنسان) and الرَّحْمَـٰن (الرحمن).
      const plain = normForMatch(stripped);
      const expanded = normForMatch(stripped.replace(/\u0670/g, 'ا'));
      return expanded !== plain ? [plain, expanded] : [plain];
    });

    const paras = bodyText.split('\n').map((p) => p.trim()).filter(Boolean);
    const buckets: string[][] = Array.from({ length: sMeta.ayas }, () => []);
    let curAya = 0;

    for (const p of paras) {
      if (buckets[0].length > 0) {
        const quotes = [...p.matchAll(/\{([^}]{4,120})\}/g)]
          .map((m) => normForMatch(m[1]))
          .filter((q) => q.split(' ').length >= 2);
        if (quotes.length) {
          const q = quotes[0];
          for (let a = curAya; a < Math.min(sMeta.ayas, curAya + 8); a++) {
            const hit = ayahVariants[a].some(
              (an) => an && (an.includes(q) || (q.length >= 12 && q.includes(an) && an.length >= 6)),
            );
            if (hit) {
              if (a > curAya) curAya = a;
              break;
            }
          }
        }
      }
      buckets[curAya].push(p);
    }

    for (let a = 0; a < sMeta.ayas; a++) {
      if (buckets[a].length) suras[s - 1][a] = buckets[a].join('\n\n');
    }
  }
  return suras;
}
