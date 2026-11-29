import { REMOTE_TAFSIRS, parseShamelaAjibahHtml, parseTafsirFile, spa5kToAyat } from './tafsir-library.service';

describe('spa5kToAyat', () => {
  it('keeps a passage repeated over several ayat on the first one only', () => {
    const out = spa5kToAyat([
      { ayah: 2, text: 'B' }, { ayah: 1, text: 'A' }, { ayah: 3, text: 'B' }, { ayah: 4, text: '<p>C</p>' }, { ayah: 9, text: 'x' },
    ], 5);
    expect(out).toEqual(['A', 'B', '', 'C', '']);
  });

  it('drops printed page markers', () => {
    expect(spa5kToAyat([{ ayah: 1, text: 'صفحة ١٣٧\nالبسملة اسم' }, { ayah: 2, text: '(p-٣٦٩)سورة الإخلاص' }], 2))
      .toEqual(['البسملة اسم', 'سورة الإخلاص']);
  });
});

describe('REMOTE_TAFSIRS', () => {
  it('has unique ids and every open-dataset or archive entry names its source', () => {
    const ids = REMOTE_TAFSIRS.map((t) => t.apiId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(REMOTE_TAFSIRS.filter((t) => t.provider === 'spa5k').every((t) => !!t.slug)).toBe(true);
    expect(REMOTE_TAFSIRS.filter((t) => t.provider === 'archive').every((t) => !!t.archiveUrl?.startsWith('https://archive.org/'))).toBe(true);
    expect(REMOTE_TAFSIRS.some((t) => t.apiId === 700_003 && t.nameAr.includes('روح المعاني'))).toBe(true);
    expect(REMOTE_TAFSIRS.some((t) => t.apiId === 700_032 && t.nameAr.includes('ابن عجيبة'))).toBe(true);
  });
});

describe('parseShamelaAjibahHtml', () => {
  it('parses Suras 1–54 by Shamela markers and Suras 55+ by headings and Quran quotes', () => {
    const meta = Array.from({ length: 56 }, (_, i) => ({ start: i * 3, ayas: 3 }));
    const texts = Array.from({ length: 56 * 3 }, () => '');
    texts[54 * 3 + 0] = 'ٱلرَّحْمَـٰنُ عَلَّمَ ٱلْقُرْءَانَ';
    texts[54 * 3 + 1] = 'خَلَقَ ٱلْإِنسَـٰنَ';
    texts[54 * 3 + 2] = 'عَلَّمَهُ ٱلْبَيَانَ';
    texts[55 * 3 + 0] = 'إِذَا وَقَعَتِ ٱلْوَاقِعَةُ';
    texts[55 * 3 + 1] = 'لَيْسَ لِوَقْعَتِهَا كَاذِبَةٌ';

    const html = [
      '<p>[سورة الفاتحة (1) : آية 1]<br>تفسير البسملة (1/52)</p>',
      '<p>[سورة الفاتحة (1) : الآيات 2 الى 3]<br>تفسير الحمد</p>',
      '<p>[سورة القمر (54) : آية 1]<br>اقتربت الساعة (5/537)</p>',
      '<hr width="95%" color="#000080"><p>سورة الرحمن<br>',
      'يقول الحق: {الرحمن علم القرآن} تفسير الأولى (7/266)<br>',
      'ثم قال: {خلق الإنسان} تفسير الثانية<br>',
      '{علمه البيان} تفسير الثالثة</p>',
      '<br><br>سورة الواقعة<br>',
      'مقدمة: {ليس لوقعتها كاذبة} تبدأ عند الآية الأولى حتى لا تفرغ الأولى<br>',
      'تفصيل: {ليس لوقعتها كاذبة} تفسير الثانية',
    ].join('');

    const out = parseShamelaAjibahHtml(html, meta, texts);
    expect(out[0][0]).toBe('تفسير البسملة');
    expect(out[0][1]).toBe('تفسير الحمد');
    expect(out[0][2]).toBe('');
    expect(out[53][0]).toBe('اقتربت الساعة');
    expect(out[54][0]).toContain('تفسير الأولى');
    expect(out[54][0]).not.toContain('(7/266)');
    expect(out[54][1]).toContain('تفسير الثانية');
    expect(out[54][2]).toContain('تفسير الثالثة');
    // First paragraph of Sura 56 stays on aya 1 even if it quotes aya 2
    expect(out[55][0]).toContain('تبدأ عند الآية الأولى');
    expect(out[55][1]).toContain('تفسير الثانية');
  });
});

const counts = [7, 286, 200];

describe('parseTafsirFile', () => {
  it('reads the app format with name, author, language and source', () => {
    const file = JSON.stringify({
      type: 'muslim-friend-tafsir', name: 'في ظلال القرآن', nameEn: 'Fi Zilal al-Quran', author: 'سيد قطب',
      lang: 'ar', source: 'نسخة شخصية', ayahs: { '1:1': 'الفاتحة <b>مكية</b>', '2:255': 'آية الكرسي', '2:256': '' },
    });
    const t = parseTafsirFile(file, counts);
    expect(t.nameAr).toBe('في ظلال القرآن - سيد قطب');
    expect(t.nameEn).toBe('Fi Zilal al-Quran');
    expect(t.lang).toBe('ar');
    expect(t.source).toBe('نسخة شخصية');
    expect(t.suras[0][0]).toBe('الفاتحة مكية');
    expect(t.suras[1][254]).toBe('آية الكرسي');
    expect(t.suras[1][255]).toBe('');
    expect(t.filled).toBe(2);
    expect(t.suras.map((s) => s.length)).toEqual(counts);
  });

  it('accepts a bare verse map (QUL style) and treats verse-key values as "explained with an earlier verse"', () => {
    const file = JSON.stringify({ '2:1': { text: 'الم' }, '2:2': '2:1', '9:1': 'out of range', 'x': 'junk' });
    const t = parseTafsirFile(file, counts, 'my-tafsir.json');
    expect(t.nameAr).toBe('my-tafsir');
    expect(t.suras[1][0]).toBe('الم');
    expect(t.suras[1][1]).toBe('');
    expect(t.filled).toBe(1);
  });

  it('rejects non-JSON, wrong shapes and files without any text', () => {
    expect(() => parseTafsirFile('not json', counts)).toThrow('not-json');
    expect(() => parseTafsirFile('[1,2]', counts)).toThrow('bad-format');
    expect(() => parseTafsirFile('{"1:1": ""}', counts)).toThrow('empty');
  });
});

describe('passage tafsir (في ظلال القرآن) split per ayah', () => {
  const passage = [
    '(1) سورة الفاتحة مكيّة وآياتها سبع',
    '',
    '[سورة الفاتحة (1) : الآيات 1 الى 7]',
    'بِسْمِ اللَّهِ الرَّحْمنِ الرَّحِيمِ (1)',
    'الْحَمْدُ لِلَّهِ رَبِّ الْعالَمِينَ (2) الرَّحْمنِ الرَّحِيمِ (3) مالِكِ يَوْمِ الدِّينِ (4) إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ (5)',
    'اهْدِنَا الصِّراطَ الْمُسْتَقِيمَ (6) صِراطَ الَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ الْمَغْضُوبِ عَلَيْهِمْ وَلا الضَّالِّينَ (7)',
    'يردد المسلم هذه السورة، وفيها «اهْدِنَا الصِّراطَ الْمُسْتَقِيمَ» في كل ركعة.',
    'ويجيء التوجه إلى الله بالحمد: «الْحَمْدُ لِلَّهِ رَبِّ الْعالَمِينَ» .. شرح الحمد.',
    'ثم تجيء الكلية الثالثة:',
    '«مالِكِ يَوْمِ الدِّينِ» .. شرح الملك. 2- «إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ» .. شرح العبادة.',
    'وتتمة عن العبادة.',
  ].join('\n');

  it('files each paragraph under the ayah it quotes, takes the opening as the introduction and ignores out-of-order quotes', () => {
    const t = parseTafsirFile(JSON.stringify({ type: 'al-uns-billah-tafsir', name: 'في ظلال القرآن', ayahs: { '1:1': passage } }), counts);
    const f = t.suras[0];
    // The title line has nothing under it: the paragraphs before the first quoted ayah are the sura's «مقدمة».
    expect(t.intros[0]).toBe('سورة الفاتحة مكيّة وآياتها سبع\nيردد المسلم هذه السورة، وفيها «اهْدِنَا الصِّراطَ الْمُسْتَقِيمَ» في كل ركعة.');
    // The opening quotes ayah 6 before the commentary reaches it: that quote does not move anything to ayah 6.
    expect(f[0]).toBe('');
    expect(f.join(' ')).not.toContain('(2)');
    expect(f[1]).toContain('شرح الحمد');
    expect(f[2]).toBe('');
    // "ثم تجيء الكلية الثالثة:" goes with the quote it introduces.
    expect(f[3]).toContain('ثم تجيء الكلية الثالثة:');
    expect(f[3]).toContain('شرح الملك');
    expect(f[4]).toContain('شرح العبادة');
    expect(f[4]).toContain('وتتمة عن العبادة');
    expect(f[5]).toBe('');
    expect(t.filled).toBe(3);
  });

  it("lifts the next sura's introduction from the end of a passage and keeps suras without one empty", () => {
    const fatiha = [
      '[سورة الفاتحة (1) : الآيات 1 الى 7]',
      'بِسْمِ اللَّهِ الرَّحْمنِ الرَّحِيمِ (1) الْحَمْدُ لِلَّهِ رَبِّ الْعالَمِينَ (2)',
      'تبدأ السورة: «بِسْمِ اللَّهِ الرَّحْمنِ الرَّحِيمِ» .. شرح البسملة.',
      '(2) سورة البقرة مدنيّة',
      'وآياتها ستّ وثمانون ومائتان',
      'هذه السورة من أوائل ما نزل بعد الهجرة.',
    ].join('\n');
    const baqara = '[سورة البقرة (2) : الآيات 1 الى 2]\nالم (1) ذلِكَ الْكِتابُ لا رَيْبَ فِيهِ (2)\n«ذلِكَ الْكِتابُ لا رَيْبَ فِيهِ» .. شرح الكتاب.';
    const t = parseTafsirFile(JSON.stringify({ type: 'al-uns-billah-tafsir', ayahs: { '1:1': fatiha, '2:1': baqara } }), counts);
    expect(t.suras[0][0]).toBe('تبدأ السورة: «بِسْمِ اللَّهِ الرَّحْمنِ الرَّحِيمِ» .. شرح البسملة.');
    expect(t.intros[0]).toBe('');
    expect(t.intros[1]).toBe('سورة البقرة مدنيّة وآياتها ستّ وثمانون ومائتان\nهذه السورة من أوائل ما نزل بعد الهجرة.');
    expect(t.suras[1][1]).toContain('شرح الكتاب');
    expect(t.intros[2]).toBe('');
  });
});
