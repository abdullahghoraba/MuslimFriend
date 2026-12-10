// The audio library beyond whole-sura recitations: ibtihalat and tawashih of the great Egyptian munshideen,
// recitations by sheikhs whose recordings are not numbered by sura, and anasheed without music (for adults and for
// children). Every file is streamed from archive.org (or downloaded there) only when the user plays it.
// Only items whose content was checked by hand: nothing combative or political, no music, and nothing by
// Mishary Alafasy or Abdurrahman As-Sudais. Collections marked public domain on archive.org come first.
// Usage: node scripts/build-audio-library.mjs   (writes public/assets/audio/library.json)

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ARCHIVE = 'https://archive.org';

/** Words and phrases dropped from file names (uploaders' notes, not titles). */
const NOISE = [
  /اشترك بالقناة.*$/, /فيديو\s*نـ?ـ?ادر(\s*جد[اًً]+)?/g, /جود[ةه]\s*عالي[ةه](\s*جد[اًً]?)?/g, /\bHD\b/g, /حصري[اًّ]*ت?/g, /حصريّات/g,
  /روائع\s*(و\s*)?نوادر/g, /روائع\s*الزمن\s*الجميل/g, /\bmp3\b/gi, /للتاريخ/g, /ابدا+ع/g, /لايوصف/g, /من أروع ما يكون/g,
  /احمد عبده ومدارس التلاوة/g, /يا سلام على النوادر/g, /كنز ثمين\s*!?/g, /(^|\s)زمان(?=\s|$)/g, /_\./g, /\.\./g,
];

/** "001  title.mp3" → "title", without the artist's own name and the uploader's notes. */
function clean(name, strip = []) {
  let t = name.replace(/\.mp3$/i, '').replace(/^\s*\d{1,3}\s*[-.)_]?\s*/, '');
  for (const s of strip) t = t.split(s).join(' ');
  for (const n of NOISE) t = t.replace(n, ' ');
  t = t.replace(/\s_\s/g, ' - ').replace(/_/g, ' ').replace(/\b0\d{10}\b/g, '').replace(/(^|\s)\d{6,8}(?=\s|$)/g, ' ')
    .replace(/[\p{Extended_Pictographic}\u2764\ufe0f#]/gu, '').replace(/ي{3,}/g, 'ي');
  t = t.replace(/\s*\/\/\s*/g, ' - ').replace(/\s*\|\s*/g, ' - ').replace(/[‎‏‪-‮]/g, '');
  t = t.replace(/\s+/g, ' ').replace(/^[\s\-–_.،,:!]+|[\s\-–_.،,:!]+$/g, '').replace(/(\s-\s)+/g, ' - ').replace(/-\s*-/g, '-');
  return t.replace(/^[\s\-–_.،,:=ـ]+|[\s\-–_.،,:=ـ]+$/g, '').trim();
}

/** "04:03" or "243.2" → seconds. */
function seconds(length) {
  if (!length) return 0;
  const parts = String(length).split(':').map(Number);
  return Math.round(parts.reduce((a, p) => a * 60 + p, 0));
}

async function metadata(item) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${ARCHIVE}/metadata/${item}`, { signal: AbortSignal.timeout(30_000) });
      const meta = await res.json();
      if (!meta.files) throw new Error('no files');
      return meta;
    } catch (e) {
      if (attempt >= 5) throw new Error(`${item}: ${e}`);
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
    }
  }
}


const SURAS = JSON.parse(readFileSync(resolve(root, 'public/assets/quran/meta.json'), 'utf8')).suras.map((x) => x.name);
const plain = (t) => t.replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[\u064B-\u0652\u0640]/g, '');
const named = (text, n) => new RegExp('(^|[\\s\\-_،,.(=])و?' + plain(SURAS[n - 1]) + '(?=$|[\\s\\-_،,.)=])').test(text);
/** Names that also mean something else in these file names ("قرآن الفجر", "قناة الناس", "فجر الجمعة"…). */
const RISKY = new Set(['الفجر', 'الناس', 'النصر', 'القدر', 'العصر', 'الشمس', 'الليل', 'النور', 'الحج', 'الفتح', 'الملك', 'الجمعه', 'محمد', 'البلد', 'الشرح']);

/**
 * A live recitation named like "036 s 36 73 75 … يس والمزمل … 1982": the suras the uploader numbered that the name
 * also spells out (or the first number, if it names none), and the year. Null for what is not a sura recitation.
 */
function suraTitle(name) {
  const m = name.replace(/\.mp3$/i, '').match(/^\s*(\d{1,3})\s*(?:\d{1,3}\s+)?s+\s*((?:\d{1,3}(?:\s+|$))*)(.*)$/i);
  if (!m || /الجزء/.test(m[3])) return null;
  const numbers = [...m[2].trim().split(/\s+/).filter(Boolean).map(Number), Number(m[1])].filter((n) => n >= 1 && n <= 114);
  if (!numbers.length) return null;
  const text = plain(m[3]);
  const said = SURAS.map((_, i) => i + 1).filter((n) => named(text, n) && (numbers.includes(n) || (plain(SURAS[n - 1]).length >= 4 && !RISKY.has(plain(SURAS[n - 1])))));
  const suras = said.length ? said : [numbers[0]];
  const first = numbers.find((n) => suras.includes(n)) ?? suras[0];
  const list = [first, ...suras.filter((n) => n !== first)].slice(0, 4).map((n) => SURAS[n - 1]);
  const digits = m[3].replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660));
  const year = digits.match(/(?:^|\D)(19[4-9]\d|20[0-2]\d)(?!\d)/)?.[1];
  const title = (list.length === 1 ? 'سورة ' + list[0] : list.join(' و')) + (/قصار/.test(m[3]) && list.length < 4 ? ' وقصار السور' : '');
  return { title: year ? `${title} (${year})` : title, suras: [first, ...suras] };
}

/** Ali Mahmoud's Quran recordings in the same item as his ibtihalat. */
const QURAN_ALI_MAHMOUD = /^(الانبياء|الانفال|التكوير|الطارق|القيامة|الكهف|سورة|سوره|علي محمود ـ قصار|ماتيسر|مريم|يوسف)/;

/** Al-Bahtimi's recitations (archive.org item KamilYusufAl-Bahtimi): a part of the file name, and its title. */
const BAHTIMI = [
  ['Surah Shams', 'سورة الشمس'],
  ['(Al Imran)', 'آل عمران 25–43'],
  ['(Al Rahman)', 'سورة الرحمن'],
  ['(Al Tarek)', 'سورة الطارق'],
  ['Sura An Nisa', 'من سورة النساء'],
  ['(Taha 1-47)', 'طه 1–47'],
  ['İbrahim Suresi', 'من سورة إبراهيم'],
  ['(Fussilet, 30-47)', 'فصلت 30–47'],
  ['(Nisa, 36-54)', 'النساء 36–54'],
  ['(Surah Maide 119-120', 'المائدة 119–120 والأنعام 1–8'],
  ['Balad Eleq', 'البلد والعلق'],
  ['153-162 من سورة النساء', 'النساء 153–162'],
  ['(Buruc (12-22)', 'البروج 12–22'],
  ['(Naziat, 26-46)', 'النازعات 26–46'],
  ['Powerful Surah Qiyamah', 'سورة القيامة'],
  ['Surah Ibrahim 31-48', 'إبراهيم 31–48'],
  ['Surah al Ahzab, verses 41-48', 'الأحزاب 41–48 (سوريا 1961)'],
  ["Surah al An'am, verses 103-104", 'الأنعام 103–104'],
  ['Surah al Haj, verse 78', 'الحج 78'],
  ['Surah Ahzab', 'من سورة الأحزاب'],
  ['Surah Furqaan  سورة', 'من سورة الفرقان'],
  ['Surah Qiyaamah', 'من سورة القيامة'],
  ['Surah Yusuf', 'من سورة يوسف'],
  ['güzel kuran', 'تلاوة مختارة'],
  ['muhteşem makta', 'مقطع مختار'],
  ['Kıyame Suresi 1-40', 'القيامة 1–40'],
  ['الشيخ البهتيمى سورة البلد', 'سورة البلد'],
  ['الشيخ الحزين', 'تلاوة خاشعة'],
  ['ماتيسر من سوره الشمس', 'من سورة الشمس'],
  ['سوره القصص', 'من سورة القصص'],
  ['من سورة مريم', 'من سورة مريم'],
  ['في سورة البقرة', 'من سورة البقرة'],
  ['كامل يوسف البهتيمي سورة إبراهيم', 'من سورة إبراهيم (2)'],
  ['سورة الفتح', 'من سورة الفتح'],
  ['مقطع رائع', 'مقطع خاشع'],
  ['من سورة الرعد', 'من سورة الرعد'],
  ['من سورة الفرقان(صبا', 'من سورة الفرقان (2)'],
  ['من سورة إبراهيم(سيكا', 'من سورة إبراهيم (3)'],
  ['من سورة النمل', 'من سورة النمل'],
  ['سورة البقرة(حجاز', 'من سورة البقرة (2)'],
];

/** Abu Ali's anasheed kept: devotional, family and children's ones (his collection also has combative ones). */
const ABU_ALI = new Set([
  'عادت هموم القلب', 'هذا عبير الحب', 'نغمة العيد', 'على درب الهدى', 'طوينا صفحة الذكرى', 'أطفالنا', 'أبي مهلاً', 'القلب يفرح',
  'أنا الذي نظر الأعمى', 'أنا اليتيم', 'اسمعيني يا أخية', 'أيها الركب وقد ساروا', 'دعاني شوق منك', 'هزني شوق', 'جدد حياتك يا أخي',
  'لي إخوة حبهم في الروح متصل', 'لم ياصاحي أخطأت الطريق', 'نجوت وأشرقت شمسي', 'أمي لا أقوى ناديني', 'رب إني لك عدت',
  'رسمت أسرتنا لوحتها', 'رسول الله ربانا', 'رسول الله أخجلني نشيدي', 'رتل وزد', 'تحتل أسرتنا قلبي ووجداني', 'تنفس صدري المحزون',
  'ترفق بقلبي', 'ولد النور', 'يا حنين الشوق', 'يارفيق الدرب', 'يا يمه إنتي غلاكي', 'يا يمه لبيه', 'أرجوك مولاي', 'ملاذ العبد مولاه',
  'يا إله الوجود', 'يا بارئ الخلق', 'المشكى للباري', 'أنا احمد اللي خلقني', 'أسبح في ملكوت الله', 'أذن الفجر', 'أول حفظي',
  'بيتنا بيت سعيد', 'بنيتي بنيتي', 'براعم النور', 'دع عنك ما فات', 'إيه شهر الخير', 'إليك وجهت آمالي', 'في ظلام الليل',
  'قم ودع عنك الرقاد', 'هنا نور', 'لاح النور', 'مدرسة القرآن', 'محمد الأمين', 'نحو بيت الله', 'رباك ربك', 'شهدت العيد', 'سموت بالدين',
  'تذكر يا أخي الموت', 'ذاكرون', 'وعائلتي أمان لي', 'وقفت أناجي', 'ولدي ريحانة وجداني', 'يا قوم خافوا الله', 'يا قادماً بالتقى',
  'جزاكي الله يا بنتي', 'يا أبتاه',
]);

/**
 * The artists. Each source is an archive.org item; `pick` chooses its files (default: every original MP3),
 * `titles` sets a title by a part of the file name, `strip` removes the artist's name from titles.
 */
const SECTIONS = [
  {
    id: 'ibtihalat',
    artists: [
      { id: 'naqshabandi', ar: 'سيد النقشبندي', en: 'Sayed an-Naqshabandi', strip: ['النقشبندي[1].', '_النقشبندي.', 'النقشبندي', 'النقشبندى'],
        sources: [{ item: 'Sama3almelouk_yahoo_20160525', titles: { 'لاة على الحبيب': 'الصلاة على الحبيب فصلاته نور وطيب', 'ليلة القدر1': 'ليلة القدر', 'كاملا': 'سيدي يا رسول الله', 'ربــنا': 'ربنا', 'يــامن': 'يا من', 'وجه أول': 'ابتهالات نادرة', 'من سوريا': 'ابتهالات من سوريا', 'النقشبندي[1]': 'الإسراء والمعراج (2)', 'يامن رأئى': 'يا من رأى عمر', 'نقشبنديات': 'نقشبنديات رمضانية', 'الاذان': 'الأذان' } }] },
      { id: 'tobar', ar: 'نصر الدين طوبار', en: 'Nasr ad-Din Tobar', strip: ['الشيخ نصر الدين طوبار', 'نصر الدين طوبار', 'نصرالدين طوبار', 'ابتهالات', '-59 دقيقة'],
        sources: [{ item: '20240310_20240310_1328', pick: (f) => !f.name.startsWith('005'),
          titles: { '001': 'يا رب عدت إلى رحابك', '003': 'الابتهال الذي أبكى المستمعين', '006': 'دعاء الفجر', '007': 'يا إله العالمين', '008': 'يا مؤنسي في وحدتي يا منقذي في شدتي' } }] },
      { id: 'omran', ar: 'محمد عمران', en: 'Mohamed Omran', strip: ['الشيخ محمد عمران', 'للشيخ محمد عمران', 'محمد عمران'],
        sources: [{ item: '20240310_20240310_1330', titles: { '001': 'في الليل يا رب وفي الأسحار', '002': 'ابتهالات مختارة', '003': 'ابتهالات من بورسعيد 1987', '004': 'ساعة من ابتهالات إذاعة القرآن الكريم', '005': 'سبحان من عنت الوجوه لوجهه', '006': 'فكم لله من لطف خفي', '007': 'مناجاة وتضرع - ابتهالات الفجر', '008': 'يا سيد الكونين' } }] },
      { id: 'fashny', ar: 'طه الفشني', en: 'Taha al-Fashny', strip: [],
        sources: [{ item: '20240309_20240309_1715', titles: { '001': 'لي فيكِ يا أرض الحجاز حبيب', '002': 'إلهي إن يكن ذنبي عظيمًا', '003': 'بحراء حقًّا كنت تخلو عابدًا', '004': 'آل عمران والانفطار والفجر (1970)', '005': 'يا إله العرش', '006': 'يوم أغر وليلة غراء', '007': 'حفلة ابتهالات', '008': 'يا آل بيت النبي (حمص 1959)', '009': 'يا أيها المختار' } }] },
      { id: 'tokhy', ar: 'محمد الطوخي', en: 'Mohamed at-Tokhy', strip: [],
        sources: [{ item: '20240309_20240309_1713', titles: { '001': 'العلم يحلو كلما كررته', '002': 'عودي على أرض النبوة', '003': 'في الاحتفال بالإسراء والمعراج (1974)', '004': 'ابتهال نادر', '005': 'خير البرية أحمد', '006': 'لي فيكِ يا أرض الحجاز', '007': 'سبحان من عنت الوجوه', '008': 'يا رب إن عجز الطبيب فداوني', '009': 'مولاي كتب رحمة الناس عليك (تواشيح)', '010': 'وازدانت الدنيا بنور محمد', '011': 'يا من بهديك أفلح السعداء (تواشيح)' } }] },
      { id: 'ali-mahmoud', ar: 'علي محمود', en: 'Ali Mahmoud', strip: ['علي محمود'],
        sources: [{ item: 'Ibtehaalat_AlyM_qr', pick: (f) => !QURAN_ALI_MAHMOUD.test(f.name) && !/برنامج/.test(f.name),
          titles: { 'الاذان2': 'الأذان (2)', 'الاذان': 'الأذان' } }] },
      { id: 'bahtimi-tawashih', ar: 'كامل يوسف البهتيمي', en: 'Kamel Youssef al-Bahtimi', strip: ['- الشيخ كامل يوسف البهتيمي'],
        sources: [{ item: '2071215', pick: (f) => f.name.includes('البهتيمي') }, { item: 'KamilYusufAl-Bahtimi', pick: (f) => f.name.includes('تواشيح'),
          titles: { 'البردة': 'البردة', 'يا نبيا': 'يا نبيًّا' } }] },
      { id: 'bassatini', ar: 'عبد التواب البساتيني', en: 'Abdel Tawab al-Bassatini', strip: ['الشيخ عبدالتواب البساتيني', 'الشيخ . عبدالتواب البساتينى', 'الشيخ عبدالتواب البساتينى', 'المبتهل الشيخ عبد التواب البساتيني', 'عبدالتواب البساتينى', 'للشيخ البساتينى', 'الشيخ البساتيني'],
        sources: [{ item: '20240309_20240309_1720', titles: { '001': 'بك أستجير', '002': 'يا رب زدني مع الإيمان إيمانًا', '003': 'يا قلب', '004': 'ابتهال', '005': 'ابتهال نادر', '006': 'ابتهال في ذكراه', '007': 'وجهت وجهي لله', '008': 'أمسية مسجد سيدي خطاب (2017)', '009': 'ابتهالات', '010': 'ابتهالات مختارة' } }] },
      { id: 'husseini', ar: 'علي الحسيني', en: 'Ali al-Husseini', strip: ['الشيخ على الحسينى', 'الشيخ علي الحسيني', 'المبتهل الشيخ علي الحسيني', 'على الحسينى', 'علي الحسيني'],
        sources: [{ item: '20230917_20230917_2041', pick: (f) => !f.name.includes('ابو سريع'), titles: { '001': 'العجز لي والملك لك', '002': 'عزاء الشيخ محمد أحمد شبيب (2012)', '003': 'ابتهال من شبرا', '004': 'ابتهال (2014)', '005': 'ابتهال رمضاني', '006': 'ابتهال عن الهجرة', '007': 'مولاي خير خلق الله', '008': 'يا راحلين إلى منى', '009': 'يا رسول الله أنت الحبيب', '010': 'يا سيدي يا رسول الله', '011': 'ابتهال رمضاني (2008)', '012': 'مسجد السواح (2004)', '013': 'من أول عام في الإذاعة (1996)', '014': 'ابتهال نادر (2012)', '016': 'ابتهالات وأذان الفجر - مسجد النور', '017': 'تواشيح وابتهالات الفجر', '018': 'جاء مولد الحبيب محمد', '019': 'ما لي سواك', '020': 'ابتهال نادر - مسجد النور (2006)' } }] },
      { id: 'masters', ar: 'روائع كبار المبتهلين', en: 'Great Munshideen of the 70s and 80s', strip: [],
        sources: [{ item: '2071215', pick: (f) => !f.name.includes('البهتيمي') }] },
    ],
  },
  {
    id: 'recitations',
    artists: [
      { id: 'bahtimi', ar: 'كامل يوسف البهتيمي', en: 'Kamel Youssef al-Bahtimi', strip: [],
        sources: [{ item: 'KamilYusufAl-Bahtimi', pick: (f) => BAHTIMI.some(([k]) => f.name.includes(k)), titles: Object.fromEntries(BAHTIMI), ordered: true }] },
      { id: 'sayed-said', ar: 'سيد سعيد', en: 'Sayed Said', strip: [],
        // The two-digit series ("36 s 36 …") is short clips numbered in order, not by sura.
        sources: [{ item: '20240303_20240303_1330', suras: true, minSeconds: 240, pick: (f) => !/^\d{2}\s/.test(f.name) }] },
      { id: 'metwally', ar: 'السيد متولي عبد العال', en: 'Al-Sayed Metwally Abdel Aal', strip: [],
        sources: [{ item: '20240303_20240303_1329', suras: true, minSeconds: 240 }] },
      { id: 'ali-mahmoud-quran', ar: 'علي محمود', en: 'Ali Mahmoud', strip: ['علي محمود ـ', 'من تسجيلات اذاعة القاهره', 'من تسجيلات الاذاعه المصريه'],
        sources: [{ item: 'Ibtehaalat_AlyM_qr', pick: (f) => QURAN_ALI_MAHMOUD.test(f.name),
          titles: { 'الطارق1-17': 'الطارق 1–17 والضحى 1–5', 'سورة التكوير 1': 'التكوير (2)', 'الكهف من الاية 1': 'الكهف 1–31 (حفلة)', 'الانبياء من الاية': 'الأنبياء 48–69', 'الانفال من الاية': 'الأنفال 59–69', 'مريم اية 29': 'مريم 29–36' } }] },
    ],
  },
  {
    id: 'anasheed',
    artists: [
      { id: 'abu-ali', ar: 'أبو علي', en: 'Abu Ali', strip: [' - أبو علي', '(أبو علي)'],
        sources: [{ item: 'Abou.Ali_Compile-Up-By-MusleM', useTitle: true, pick: (f) => ABU_ALI.has(clean(f.title ?? '', [' - أبو علي'])) }] },
      { id: 'osama-salman', ar: 'أسامة السلمان', en: 'Osama Al-Salman', strip: [' HD'],
        sources: [{ item: 'anasheed-osama-salman' }] },
    ],
  },
  {
    id: 'kids',
    artists: [
      { id: 'kids-138', ar: 'أناشيد الأطفال', en: 'Children’s Anasheed', strip: [],
        sources: [{ item: 'khaled_alridwany_1_201704', pick: (f) => /[؀-ۿ]/.test(f.name) && !/راية الإخوة|مليك الجان/.test(f.name),
          titles: { 'ا  ب  للأطفال': 'أ ب للأطفال', '( الكون )': 'الكون - سبحان الله الخالق', 'من ذا الذي_': 'من ذا الذي' }, strip: ['اناشيد محبوب-6']  }] },
      { id: 'kids-ramadan', ar: 'أناشيد رمضان للأطفال', en: 'Ramadan Anasheed for Children', strip: [],
        sources: [{ item: 'AnashidAtfal-QN', useTitle: true }] },
      { id: 'kids-prophets', ar: 'قصص الأنبياء للأطفال', en: 'Prophets’ Stories for Children', strip: ['عليه السلام'],
        sources: [{ item: 'Anachid1-QN' }] },
    ],
  },
];

const out = { fetched: new Date().toISOString().slice(0, 10), sections: [] };
const cache = new Map();
for (const section of SECTIONS) {
  const artists = [];
  for (const a of section.artists) {
    const tracks = [];
    const items = [];
    for (const src of a.sources) {
      if (!cache.has(src.item)) cache.set(src.item, await metadata(src.item));
      const meta = cache.get(src.item);
      const itemIndex = items.push(src.item) - 1;
      const files = meta.files
        .filter((f) => /\.mp3$/i.test(f.name) && (f.source === 'original' || !/\.mp3$/i.test(f.original ?? '.mp3')) && (!src.pick || src.pick(f)))
        .sort((x, y) => x.name.localeCompare(y.name, 'ar', { numeric: true }));
      for (const f of files) {
        if (src.minSeconds && seconds(f.length) < src.minSeconds) continue;
        if (src.suras) {
          const found = suraTitle(f.name);
          if (!found) continue;
          const d = seconds(f.length);
          // The same recording uploaded twice under two names: same length, same sura.
          if (tracks.some((t) => Math.abs(t.d - d) <= 2 && t.suras?.some((n) => found.suras.includes(n)))) continue;
          const same = tracks.filter((t) => t.base === found.title).length;
          tracks.push({ t: same ? `${found.title} · ${same + 1}` : found.title, base: found.title, suras: found.suras, i: itemIndex, f: f.name, d, s: Number(f.size) || 0, o: found.suras[0] });
          continue;
        }
        const named = Object.entries(src.titles ?? {}).find(([k]) => (/^\d{3}$/.test(k) ? f.name.startsWith(k) : f.name.includes(k)) || (src.useTitle && (f.title ?? '').includes(k)));
        const strip = [...a.strip, ...(src.strip ?? [])];
        const title = named?.[1] ?? (clean(src.useTitle && f.title ? f.title : f.name, strip) || clean(f.title ?? '', strip));
        if (!title || /^(المبتهل|الشيخ)$/.test(title)) throw new Error(`${a.id}: no title for ${f.name}`);
        if (tracks.some((t) => t.t === title && Math.abs(t.d - seconds(f.length)) < 5)) continue; // the same recording twice
        tracks.push({ t: title, i: itemIndex, f: f.name, d: seconds(f.length), s: Number(f.size) || 0, o: src.ordered ? Object.keys(src.titles).findIndex((k) => f.name.includes(k)) : 0 });
      }
      const license = meta.metadata.licenseurl ?? '';
      src.pd = /publicdomain/.test(license);
    }
    if (!tracks.length) throw new Error(`${a.id}: no tracks`);
    tracks.sort((x, y) => x.o - y.o);
    for (const t of tracks) delete t.o, delete t.base, delete t.suras;
    artists.push({ id: a.id, ar: a.ar, en: a.en, items, pd: a.sources.every((s) => s.pd), tracks });
    console.log(`${section.id}/${a.id}: ${tracks.length} tracks, ${Math.round(tracks.reduce((x, t) => x + t.d, 0) / 60)} min`);
  }
  out.sections.push({ id: section.id, artists });
}

writeFileSync(resolve(root, 'public/assets/audio/library.json'), JSON.stringify(out));
console.log('wrote public/assets/audio/library.json');
