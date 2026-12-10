/** Retry a fetch-returning thunk on 429/5xx with exponential backoff.
 *  Keeps us within free-tier rate limits without failing the whole request. */
export async function withRetry(
  fn: () => Promise<Response>,
  { retries = 4, baseMs = 500 }: { retries?: number; baseMs?: number } = {},
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fn();
      if (res.status === 429 || res.status >= 500) {
        if (attempt === retries) return res;
        await sleep(baseMs * 2 ** attempt);
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt === retries) throw err;
      await sleep(baseMs * 2 ** attempt);
    }
  }
  throw lastErr;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
