import { vi } from 'vitest';
import { eachLimit, fetchRetry, retriable } from './net';

describe('downloads on a weak connection', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tries again after a dropped connection or a busy server, and gives the answer', async () => {
    const answers = [() => Promise.reject(new TypeError('Failed to fetch')), () => Promise.resolve(new Response('', { status: 503 })), () => Promise.resolve(new Response('ok'))];
    const fetch = vi.fn(() => answers.shift()!());
    vi.stubGlobal('fetch', fetch);
    const res = await fetchRetry('https://example.test/a.mp3', {}, { backoffMs: 1 });
    expect(await res.text()).toBe('ok');
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not try again a file that is not there', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response('', { status: 404 })));
    vi.stubGlobal('fetch', fetch);
    const res = await fetchRetry('https://example.test/missing.mp3', {}, { backoffMs: 1 });
    expect(res.status).toBe(404);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(retriable(404)).toBe(false);
    expect(retriable(429)).toBe(true);
  });

  it('fails after the last attempt', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(fetchRetry('https://example.test/a', {}, { tries: 2, backoffMs: 1 })).rejects.toThrow('Failed to fetch');
  });

  it('runs a few at a time and reports a failure', async () => {
    let running = 0;
    let most = 0;
    const done: number[] = [];
    await eachLimit([1, 2, 3, 4, 5, 6, 7, 8, 9], 4, async (n) => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 2));
      running--;
      done.push(n);
    });
    expect(most).toBe(4);
    expect(done.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    await expect(eachLimit([1, 2, 3], 2, async (n) => { if (n === 2) throw new Error('x'); })).rejects.toThrow('x');
  });
});
