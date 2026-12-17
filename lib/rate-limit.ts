/**
 * Basic per-session rate limiting for the model-backed routes (drafts,
 * reminder) so a double click cannot burn model quota. Fixed window,
 * in-process state (per server instance — a backstop, not a distributed quota).
 */
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 20;

interface WindowEntry {
  count: number;
  resetAt: number;
}

const windows = new Map<string, WindowEntry>();

export function checkRateLimit(
  key: string,
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const now = Date.now();
  // Opportunistic cleanup so the map cannot grow unbounded.
  if (windows.size > 1000) {
    for (const [k, entry] of windows) {
      if (now >= entry.resetAt) windows.delete(k);
    }
  }
  const entry = windows.get(key);
  if (!entry || now >= entry.resetAt) {
    windows.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return { allowed: true };
  }
  if (entry.count >= MAX_REQUESTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  entry.count += 1;
  return { allowed: true };
}
