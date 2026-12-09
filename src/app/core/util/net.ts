/**
 * Downloads that hold on through a weak connection. On a phone a request now and then fails or hangs (mobile data
 * between two masts, a Wi-Fi that sleeps): before, one such request among a sura's 286 ayat stopped the whole
 * download with «تحقق من الاتصال» while the reader was online. Each request now has a time limit, and is tried again
 * (after a short wait) when the network failed or the server was busy; an answer like 404 is not tried again.
 */

export interface RetryOptions {
  /** Attempts in all (default 3). */
  tries?: number;
  /** Time limit of one attempt in ms (default 30 s); 0 for none. */
  timeoutMs?: number;
  /** Wait before the 2nd attempt in ms, doubled each time after (default 800). */
  backoffMs?: number;
  /** Stops waiting and trying (the reader cancelled). */
  signal?: AbortSignal;
}

/** A server answer worth trying again: busy, overloaded, or timed out on its side. */
export function retriable(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), reject(signal.reason)), { once: true });
  });

/** AbortSignal.timeout(), or the same by hand on an older WebView. */
function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(new DOMException('timeout', 'TimeoutError')), ms);
  return c.signal;
}

/** One signal that aborts when any of [signals] does (AbortSignal.any is missing on older WebViews). */
function anySignal(signals: AbortSignal[]): AbortSignal | undefined {
  if (signals.length < 2) return signals[0];
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals);
  const c = new AbortController();
  for (const s of signals) {
    if (s.aborted) c.abort(s.reason);
    else s.addEventListener('abort', () => c.abort(s.reason), { once: true });
  }
  return c.signal;
}

/** fetch() with a time limit and retries; resolves with the last answer (check .ok), or rejects after the last failure. */
export async function fetchRetry(url: string, init: RequestInit = {}, opts: RetryOptions = {}): Promise<Response> {
  const { tries = 3, timeoutMs = 30_000, backoffMs = 800, signal } = opts;
  let lastError: unknown;
  for (let attempt = 1; attempt <= tries; attempt++) {
    const signals = [signal, init.signal, timeoutMs ? timeoutSignal(timeoutMs) : undefined].filter((s): s is AbortSignal => !!s);
    try {
      const res = await fetch(url, { ...init, signal: anySignal(signals) });
      if (res.ok || !retriable(res.status) || attempt === tries) return res;
      lastError = new Error(`HTTP ${res.status}`);
    } catch (e) {
      lastError = e;
      if (signal?.aborted || init.signal?.aborted || attempt === tries) throw e;
    }
    await wait(backoffMs * 2 ** (attempt - 1), signal);
  }
  throw lastError;
}

/** Runs [fn] up to [tries] times, waiting a little longer after each failure. */
export async function retry<T>(fn: (attempt: number) => Promise<T>, tries = 3, backoffMs = 800): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      lastError = e;
      if (attempt < tries) await wait(backoffMs * 2 ** (attempt - 1));
    }
  }
  throw lastError;
}

/** Runs [work] on every item, [limit] at a time; stops at the first error (the others still running finish). */
export async function eachLimit<T>(items: readonly T[], limit: number, work: (item: T, index: number) => Promise<void>): Promise<void> {
  let next = 0;
  let failed: unknown = null;
  const worker = async () => {
    while (failed === null && next < items.length) {
      const i = next++;
      try {
        await work(items[i], i);
      } catch (e) {
        failed ??= e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failed !== null) throw failed;
}
