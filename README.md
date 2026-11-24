# Al-Uns Billah · الأُنس بالله

An ad-free, tracking-free athkar, Quran and hadith app for Android (offline first), built with Ionic + Angular + Capacitor
and a native Kotlin plugin (`AthkarOverlay`) for what a WebView cannot do.
18 languages (Arabic by default, right-to-left; English, Urdu, Persian, Turkish, Indonesian, Malay and more).

- No ads, no analytics, no Firebase, no accounts. The internet is used only to fetch public content (recitations,
  radio, hadith, extra mushafs and tafsirs); nothing about the user is sent.
- Every dhikr shows its source; Quran text is copied verbatim from Tanzil at build time.
- Athkar shown over other apps, reminders tied to prayer times, reorderable lists, tasbih, local stats.

## Features

- **Quran:** 604-page Madinah mushaf on the 15 lines of the 1421 King Fahd print (KFGQPC Hafs font and text), juz/hizb/rub', paper/sepia/night themes,
  tafsir per ayah (al-Muyassar, al-Jalalayn and Saheeh International bundled; 7 more downloadable for offline use),
  word by word per ayah (each word's meaning in English, Urdu, Indonesian, Bengali, Turkish, Persian or Hindi, its
  transliteration and recitation, from quran.com; a sura opened once stays on the phone),
  43 reciters verse-by-verse (EveryAyah, searchable picker) with highlighting, repeat, range loop, speed and offline sura downloads,
  coloured bookmarks, starred ayat, colour highlights with topics, notes, khatmah plans with daily wird, search
  without diacritics, verse of the day, Qibla, Hijri date.
- **Mushafs & qira'at:** choose the mushaf the Quran tab opens: Madinah (built in), colour-coded tajweed (the same
  pages and Tanzil text, rules from quran.com's tajweed markup moved onto it letter by letter; words that do not line
  up stay plain), the Egyptian Shamarly mushaf (read in the main reader like the Madinah mushaf, with font size, highlights,
  bookmarks, notes, hifz, tafsir and recitation, on its own 522 pages that break inside ayat exactly where the printed
  pages do: `scripts/shamarly-ayat/splits.py` estimates each break from the scans and every one of the 368 mid-ayah
  page starts was checked by eye, `checked.json`; the scanned pages from archive.org/details/shamerly one tap away,
  each ayah tappable there too, areas found by `scripts/shamarly-ayat` (Python + OpenCV); page map from the
  open-source Shamarly app, `node scripts/build-shamarly.mjs`), and seven riwayat with their own
  text, font and pages from the King Fahd Complex (Warsh, Qalun, Shu'bah, ad-Duri, as-Susi, al-Bazzi, Qunbul;
  github.com/thetruetruth/quran-data-kfgqpc). Shamarly page images have no stated licence: confirm before publishing.
- **Tasmee' (recite and be corrected):** choose ayat, recite from memory (text hidden or shown), the app follows word by
  word and marks wrong and skipped words, optionally stopping at a mistake to show the right words and play the ayah;
  stuck while reciting from memory, «نسيت» (I forgot) shows the next word, word by word or the rest of the ayah, and
  those words count as forgotten (a mistake, marked in indigo and listed as one place per ayah; `forgot.ts`);
  score, mistakes to review, history. Engines: the phone's speech recognition (native `SpeechPlugin.kt`) or, after an
  36 MB download, a Quran recitation model on the phone (`Abdou/quran-asr-small`, MIT, Conformer-CTC trained on
  reciters and ordinary people reciting into phones; its Kaldi fbank front end in `qasr-features.ts`, run by
  onnxruntime-web in a worker, its WebAssembly downloaded and cached with the model), offline. Google's recogniser is biased toward the ayat
  (Android 13+, segmented session) and the alternative that fits the ayat is chosen. The offline engine listens in
  phrases (pauses found against the room's quietest moments; a breath is not voice), reads a phrase again joined with
  the one before when that fits the ayat better (a pause inside an ayah), and checks each mistake against the audio
  itself (CTC forced scoring, `ctc-score.ts`) before showing it; mistakes are announced from finished phrases only.
  Measured on ordinary non-Arab reciters' phone recordings labelled correct (RetaSy Quranic Audio Dataset, two shards,
  243 ayat): 1.5% of words wrongly marked (1.0.13: 39%), and every skipped or replaced ayah in built sessions caught.
  Lives in the Hifz page's second tab (the third is «test yourself»). Words only, not tajweed. e2e: Al-Husary's
  al-Fatihah, clean and with room noise, played into a fake microphone is followed at 100%, and a skipped ayah is caught.
- **Recitation studio:** record your recitation as sound or video (front/back camera), with on-phone AI noise removal
  (GTCRN; RNNoise only as a fallback) and a gate that quiets the pauses, voice EQ, compressor and optional room / hall /
  mosque reverb (real room noise in phone recordings: 31 dB less, sound and video); the ayat on screen and over the
  video; compare with the original; share or save to the gallery.
- **Listen:** 244 reciters with whole suras in every recorded riwayah (Hafs, Warsh, Qalun...) and 176 Quran radio
  stations from mp3quran.net: search, filter by riwayah (18 riwayat of the ten qira'at), favourites, next sura plays on its own, repeat, sleep timer,
  playback in the background with the screen off (native Media3 player: notification, lock screen, headphone and
  Bluetooth controls; the mushaf's verse-by-verse recitation too),
  suras downloaded for offline listening, one by one or the whole recording in one tap (size shown first, a queue that
  retries, stops after 3 failures in a row, can be cancelled or deleted at once). The catalogue ships in `public/assets/audio/catalog.json`
  (`node scripts/fetch-audio-catalog.mjs` refreshes it); names in other languages are fetched weekly while the page is open.
- **Athkar:** every category on one page with a counter per dhikr, sources and grades, add your own dhikr to any list,
  your own collections (e.g. Ruqyah) shown on Home, reorder anything, overlay over other apps, floating tasbih counter,
  tasbih with targets, reminders tied to prayer times, statistics, backup.
- **Hifz test** (`/hifz/test`, and Test buttons on each plan's portion and due review): the ayat are hidden and revealed
  word by word (or with first-letter hints, or a whole ayah at a time) as you recite; mark the words you got wrong, then
  retest only the ayat with mistakes (`recall-test.ts`, shared with the hadith memoriser).
- **99 Names of Allah** (`/names`): the commonly known list from at-Tirmidhi with transliteration, English and short
  Arabic meanings, a name of the day and search; the page notes that the enumeration itself is a narrator's addition.
- **More tab** (`/more`): hadith, Quran tools, athkar and tools in one place (the tab bar is Home, Quran, Tasbih, More,
  Settings); new features are added there. Home keeps the daily cards and one hadith of the day.
- **Zakat calculator** (`/zakat`): the reader lists their properties (cash and bank money in any currency, gold by
  karat, silver, trade goods, money owed to them, shares, other) and debts; the country comes from the prayer location,
  today's gold and silver prices in its currency from the open exchange-rate dataset (fawazahmed0/exchange-api on
  jsDelivr, kept for offline use), or the reader's own jeweller prices; silver or gold nisab; zakat worked out at once.
- **Share as a picture:** athkar, ayat (mushaf) and hadith, drawn on the device (`ShareService.sharePassage`).
- **Widgets:** prayer times, verse of the day and hadith of the day; the app sends a week ahead, so the daily widgets
  change at midnight without the app (`DailyWidget.kt`).

### Quran data pipeline

`content/quran-sources/` holds the Tanzil metadata, tafsir and translation files (non-commercial use) and the Amiri
Quran font. `node scripts/build-quran.mjs` validates them (114 suras, 30 juz, 240 rub', 604 pages, 15 sajdas) and writes
`public/assets/quran/`. The basmala is displayed on its own line but the stored text is never altered
(`src/app/core/quran/basmala.spec.ts` checks the split re-joins to the exact Tanzil text).

Network use: recitation MP3s from everyayah.com, whole suras and radio streams from mp3quran.net (https only;
radiojar.com stations are left out because they redirect to plain http), extra tafsirs from api.quran.com, hadith
from HadeethEnc, Dorar and jsDelivr (see Hadith). Everything is fetched over https and cached on the device; see
`docs/privacy-policy.html`. Confirm the reciters' and tafsir publishers' terms before publishing.

### Hadith

- **Library:** `/hadith` has ten collections (al-Bukhari, Muslim, the four Sunan, al-Muwatta, al-Nawawi's 42 and 40
  Qudsi built in); big books download on request in Arabic, English and the reader's language
  ([fawazahmed0/hadith-api](https://github.com/fawazahmed0/hadith-api), Unlicense, copied to
  `public/assets/licenses/hadith-api-Unlicense.txt`). `node scripts/build-hadith.mjs` builds the bundled ones from
  `content/hadith-sources/` (`--check` for reproducibility), including the narrator and source line of each.
- **Topics & explanations:** `/hadith/topics` reads the Encyclopedia of Translated Prophetic Hadiths
  ([HadeethEnc.com](https://hadeethenc.com), online, all 18 app languages): topic tree, then each hadith with its grade,
  source, explanation, lessons and word meanings.
- **Hadith of the day** (Home, online, kept for the day): from HadeethEnc in the reader's language, else from
  al-Bukhari / Muslim (`daily-online.ts`: a different one each day for decades, skipping chains without the
  Prophet's words), else one of the 81 bundled ones offline.
- **Memorise the 40 Nawawi** (`/hadith/memorize`): learn, test yourself with hidden words, and review on spaced days
  (1, 3, 7, 14, 30, 60); kept in preferences, so it is part of the backup.
- **Who narrated it, is it sound, and why:** the sheet looks up the scholars' rulings on Dorar.net
  (`dorar.service.ts`, native HTTP on Android because dorar.net sends no CORS header) and keeps them; a ruling is shown
  only for a close text match. Badges never rate higher than the source says (`sourceGradeKind`, `gradeKind`).
- **Search and saved hadith:** offline search in the available books plus an online search of every book through
  Dorar; saved hadith keep their own text, grade and note (table `hadith_bookmark`, in backups) and can be searched.

## Stack (all versions pinned exactly)

| Part | Version |
| --- | --- |
| Angular (standalone, zoneless, signals) | 22.2.3 |
| Ionic Framework (`@ionic/angular`) | 9.0.8 |
| Capacitor core / android / cli | 8.5.3 |
| `@capacitor-community/sqlite` (sql.js pinned to 1.11.0 for the web dev build) | 8.1.1 |
| `@ngx-translate/core` + `http-loader` | 18.0.0 |
| `adhan` (prayer times, on-device) | 4.4.6 |
| Android: compileSdk / targetSdk / minSdk | 36 / 36 / 26 |
| AGP / Gradle / Kotlin / JDK | 8.13.0 / 8.14.3 / 2.3.21 / 21 |

## Requirements

- Node.js 22 and npm 10
- JDK 21. `scripts/gradle.mjs` (used by the npm scripts) picks `ATHKAR_JAVA_HOME` if set, otherwise
  `C:\Program Files\Android\openjdk\jdk-21.0.8`, so a machine-wide `JAVA_HOME` pointing at an older JDK is fine.
- Android SDK with Platform 36 and Build-Tools 36.0.0. Point `android/local.properties` at it:
  `sdk.dir=E\:/Android/Sdk` (forward slashes; the file is git-ignored).

## Run

```bash
npm ci
npm start                 # http://localhost:4200 — browser dev mode (SQLite via jeep-sqlite/IndexedDB)
```

The native plugin has a browser stand-in (`src/app/native/athkar-overlay.ts`) so every screen works in the browser;
the overlay itself and notifications only exist on Android.

### On a device or emulator

```bash
npm run apk:debug         # i18n + content + web build + cap sync + assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
npx cap open android      # or open in Android Studio and press Run
```

## Tests

```bash
npm test                  # content validation + Vitest unit tests (services, prayer times, counters, backup, stats)
npm run test:android      # JVM unit tests for the overlay rules (quiet hours, rotation, timing)
npm run e2e               # Playwright end-to-end tests against the browser build (uses installed Chrome)
```

## Release build and signing (Play App Signing)

1. **Create the upload key once** (you choose the password; never commit it):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\create-upload-key.ps1
   ```
   This writes `android/upload-keystore.jks` and `android/keystore.properties` (both git-ignored).
   **Back up both** (password manager + offline copy).
2. **Build the signed bundle:**
   ```bash
   npm run release
   # → android/app/build/outputs/bundle/release/app-release.aab
   ```
   Without `keystore.properties` the same command produces an unsigned bundle (useful for CI checks).
3. In Play Console create the app, keep **Play App Signing** enabled (Google holds the app-signing key; your key is
   only the *upload* key), and upload the AAB to Internal testing first.
4. Bump `versionCode` / `versionName` in `android/app/build.gradle` for every upload.

Release builds use R8 (`minifyEnabled`, `shrinkResources`); keep rules for Capacitor's reflective plugin calls are in
`android/app/proguard-rules.pro`.

## Content pipeline

```
content/categories.json          12 categories
content/athkar.source.json       items; Quran items reference {s, from, to, words?} only
content/tanzil/quran-uthmani.txt Tanzil Uthmani v1.1 (CC BY 3.0) — never edit
scripts/build-content.mjs        → public/assets/data/athkar.json + content/review.csv
```

- `npm run content` rebuilds; `npm run content:check` validates only (runs in `npm test`).
- Every item ships with `reviewed: false`. **Before release a qualified person must verify each row of
  `content/review.csv` against its source**, filling `reviewed`, `reviewer`, `review_date`, `corrections`.
  `reviewer_note` flags references whose numbering differs between editions. Apply corrections in
  `athkar.source.json` and bump `contentVersion` (user order/overlay choices are preserved on re-seed).
- Hadith text is never paraphrased; `virtue*` fields are short summaries labelled "Virtue (summary)".

## Translations

Strings live in `public/assets/i18n/{ar,en}.json`. To add strings without editing the same file in parallel, put
`i18n-fragments/<feature>.{ar,en}.json` and run `npm run i18n` (merges, deletes the fragments, and fails if the two
languages have different keys).

## Architecture

```
src/app/core/db/            SQLite connection + append-only migrations
src/app/core/services/      athkar repository, progress, tasbih, overlay, backup, stats, settings, lifecycle
src/app/core/prayer/        adhan wrapper, next prayer, 30-day reminder planner (pure, unit-tested)
src/app/native/             TypeScript API of the AthkarOverlay and QuranAudio plugins (+ browser stand-in)
src/app/pages/              home, category (all athkar on one page with counters), tasbih, my-athkar,
                            overlay, reminders, stats, onboarding, settings, privacy
android/app/src/main/java/com/alunsbillah/app/overlay/
  AthkarOverlayPlugin.kt    Capacitor bridge (permissions, start/stop, pool, counters, reminders, location)
  OverlayService.kt         foreground service (specialUse): screen on/off/unlock receiver + coroutine timer
  OverlayWindow.kt          TYPE_APPLICATION_OVERLAY card (not focusable, not touch-modal), Amiri font, RTL
  OverlayController.kt      start rules + notification-only fallback (inexact alarms)
  ReminderScheduler.kt      next reminder as an inexact alarm (setAndAllowWhileIdle); re-sent on each app start
  Receivers.kt              boot / package-replaced restore, reminder + fallback receivers
  OverlayStore.kt           native storage so the service works without the WebView
android/app/src/main/java/com/alunsbillah/app/audio/
  AudioEngine.kt            Media3 ExoPlayer: queue, repeats, speed, stream retries, radio reconnect, sleep timer
  PlaybackService.kt        MediaSessionService (mediaPlayback): notification, lock screen, headphones, Bluetooth
  QuranAudioPlugin.kt       Capacitor bridge used by Listen and the mushaf on Android (the web build plays in the page)
```

### Android platform rules this follows (checked against developer.android.com, Oct 2026)

- Foreground service type `specialUse` + `PROPERTY_SPECIAL_USE_FGS_SUBTYPE`; no FGS timeout applies to it.
- The service starts only from a user action in the foreground, or from `BOOT_COMPLETED` / `MY_PACKAGE_REPLACED`
  (exempt from background-start limits; `specialUse` is not among the types Android 15 blocks from boot).
  On Android 15+ `SYSTEM_ALERT_WINDOW` no longer exempts a background start unless an overlay is visible, so any
  failed start (`ForegroundServiceStartNotAllowedException`) falls back to notification-only mode and the app tells
  the user on next open.
- Reminders use inexact alarms only — no `SCHEDULE_EXACT_ALARM` / `USE_EXACT_ALARM`. Prayer times shift daily, so
  the app re-plans the next 30 days on every start/resume; the native side arms only the next alarm.
- Targeting API 36: edge-to-edge is mandatory (Capacitor SystemBars `insetsHandling: 'css'` + Ionic safe-area vars),
  predictive back is on (`enableOnBackInvokedCallback="true"`; Capacitor uses `OnBackPressedCallback`).

## Device test matrix (manual, before each release)

| Check | Android 10 | 13 | 14 | 15 | 16 | Xiaomi | Samsung | Oppo |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Onboarding permissions one at a time | | | | | | | | |
| Overlay shows on unlock / interval, +1 counts sync | | | | | | | | |
| Pause 1 h / Stop from notification | | | | | | | | |
| Overlay restored after reboot | | | | | | | | |
| Fallback notice when FGS start is refused | | | | | | | | |
| Morning/evening reminders fire, tap opens the list | | | | | | | | |
| RTL/LTR switch, dark mode, large system font | | | | | | | | |
| TalkBack reads counters and controls | | | | | | | | |
| Cold start < 2 s (`adb shell am start -W`) | | | | | | | | |

## Store and policy material

- `store-assets/store-listing.md` — Arabic and English listing, feature list, screenshot plan
- `store-assets/icon-512.png`, `store-assets/feature-graphic-1024x500.png` (from `scripts/make-icon.mjs`)
- `store-assets/play-console-answers.md` — Data safety, content rating, target audience, ads, FGS declaration,
  demo-video script, release checklist
- `docs/privacy-policy.html` — publish with GitHub Pages

## Licences and credits

- Quran text: Tanzil Project — https://tanzil.net (CC BY 3.0, verbatim; notice in `public/assets/licenses/`)
- Font: Amiri — SIL Open Font License 1.1 (`public/assets/fonts/OFL.txt`)
