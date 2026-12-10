import { TestBed } from '@angular/core/testing';
import { readFileSync } from 'node:fs';
import { vi } from 'vitest';
import { LibraryService } from './library.service';

const data = JSON.parse(readFileSync('public/assets/audio/library.json', 'utf8'));

describe('the audio library (ibtihalat, recitations, anasheed)', () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(data)));
    TestBed.configureTestingModule({});
  });

  it('has the four sections, with the sheikhs asked for', async () => {
    const library = TestBed.inject(LibraryService);
    await library.load();
    expect(library.sections().map((s) => s.id)).toEqual(['ibtihalat', 'recitations', 'anasheed', 'kids']);
    for (const id of ['naqshabandi', 'tobar', 'omran', 'fashny', 'tokhy', 'ali-mahmoud', 'bahtimi', 'bahtimi-tawashih', 'sayed-said', 'metwally']) {
      expect(library.artist(id)?.tracks.length, id).toBeGreaterThan(5);
    }
  });

  it('streams every track over https from archive.org, each with a title and its own id', async () => {
    const library = TestBed.inject(LibraryService);
    await library.load();
    const tracks = library.sections().flatMap((s) => s.artists.flatMap((a) => library.tracks(a)));
    expect(tracks.length).toBeGreaterThan(400);
    expect(new Set(tracks.map((t) => t.id)).size).toBe(tracks.length);
    for (const t of tracks) {
      expect(t.url).toMatch(/^https:\/\/archive\.org\/download\/[^/]+\/[^/]+\.mp3$/i);
      expect(t.title.trim().length, t.id).toBeGreaterThan(0);
    }
  });

  it('has no recitation by Alafasy or As-Sudais and nothing combative', () => {
    const text = JSON.stringify(data);
    expect(text).not.toMatch(/afasy|afasi|عفاسي|العفاسى|sudais|سديس/i);
    expect(text).not.toMatch(/جهاد|شهيد|دمروا|الصوارم|السيف/);
  });

  it('finds tracks by title or artist', async () => {
    const library = TestBed.inject(LibraryService);
    await library.load();
    expect(library.search('طوبار').length).toBeGreaterThan(3);
    expect(library.search('ليلة القدر').some((t) => t.title.includes('ليلة القدر'))).toBe(true);
    expect(library.search('')).toEqual([]);
  });
});
