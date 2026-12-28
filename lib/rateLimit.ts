interface RateLimitEntry {
  timestamps: number[];
}

const store = new Map<string, RateLimitEntry>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  distributed?: boolean;
}

/**
 * In-memory sliding-window rate limiter keyed by user/route identifier.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number = 10,
  windowMs: number = 60_000
): RateLimitResult {
  const now = Date.now();
  const windowStart = now - windowMs;

  const entry = store.get(key) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((ts) => ts > windowStart);

  if (entry.timestamps.length >= maxRequests) {
    const oldest = entry.timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    store.set(key, entry);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
      distributed: false,
    };
  }

  entry.timestamps.push(now);
  store.set(key, entry);

  // Periodic cleanup of stale buckets to prevent unbounded map growth
  if (store.size > 1000) {
    for (const [k, v] of store.entries()) {
      if (v.timestamps.every((ts) => ts <= windowStart)) {
        store.delete(k);
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - entry.timestamps.length),
    retryAfterSeconds: 0,
    distributed: false,
  };
}

/**
 * Distributed fixed-window rate limiter using Upstash Redis REST API when
 * UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are set; falls back
 * cleanly to the in-memory limiter for local dev or single-instance deploys.
 */
export async function checkRateLimitAsync(
  key: string,
  maxRequests: number = 10,
  windowMs: number = 60_000
): Promise<RateLimitResult> {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.replace(/\/+$/, "");
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!redisUrl || !redisToken) {
    return checkRateLimit(key, maxRequests, windowMs);
  }

  const bucket = Math.floor(Date.now() / windowMs);
  const redisKey = `rl:${key}:${bucket}`;
  const ttlSeconds = Math.max(1, Math.ceil(windowMs / 1000));

  try {
    const res = await fetch(`${redisUrl}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redisToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", redisKey],
        ["PEXPIRE", redisKey, String(windowMs)],
      ]),
      signal: AbortSignal.timeout(1500),
      cache: "no-store",
    });

    if (!res.ok) {
      return checkRateLimit(key, maxRequests, windowMs);
    }

    const data = (await res.json()) as Array<{ result?: number }>;
    const count = Number(data?.[0]?.result ?? 0);
    const allowed = count <= maxRequests;

    return {
      allowed,
      remaining: Math.max(0, maxRequests - count),
      retryAfterSeconds: allowed ? 0 : ttlSeconds,
      distributed: true,
    };
  } catch {
    return checkRateLimit(key, maxRequests, windowMs);
  }
}

export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message: string = "Request timed out."
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export function checkByteSize(
  payload: string,
  maxBytes: number
): { ok: true; bytes: number } | { ok: false; bytes: number } {
  const bytes = Buffer.byteLength(payload, "utf8");
  return bytes <= maxBytes ? { ok: true, bytes } : { ok: false, bytes };
}

export async function readJsonWithLimit(
  req: Request,
  maxBytes: number
): Promise<{ ok: true; data: unknown } | { ok: false; status: number; error: string }> {
  const contentLength = req.headers.get("content-length");
  if (contentLength) {
    const declared = Number.parseInt(contentLength, 10);
    if (!Number.isNaN(declared) && declared > maxBytes) {
      return { ok: false, status: 413, error: "Request payload is too large." };
    }
  }

  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false, status: 400, error: "Could not read request body." };
  }

  if (!checkByteSize(text, maxBytes).ok) {
    return { ok: false, status: 413, error: "Request payload is too large." };
  }

  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON request body." };
  }
}
