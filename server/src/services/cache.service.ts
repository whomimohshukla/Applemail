import { cacheRedis, withTimeout } from "../config/redis.js";

/**
 * Small fail-open JSON cache on top of Redis.
 *
 * The application database lives in a remote region, so every Postgres query
 * costs a long network round-trip. Hot, safely-cacheable reads (session
 * billing summaries, company lists, recent runs, resume/preferences) are
 * served from Redis instead. Every helper swallows Redis errors: if the
 * cache is unavailable the caller simply runs its normal database query, so
 * caching can never take a page down.
 *
 * Values must be JSON-serializable. That matches what Express sends anyway
 * (Dates become ISO strings), so cached payloads are wire-identical.
 */

const inflight = new Map<string, Promise<unknown>>();

function cacheKey(key: string) {
  return `applyemail:cache:v1:${key}`;
}

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await withTimeout(cacheRedis.get(cacheKey(key)), 500, "cache read");
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function cacheSetJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  try {
    await withTimeout(cacheRedis.set(cacheKey(key), JSON.stringify(value), "EX", ttlSeconds), 500, "cache write");
  } catch {
    // Cache write failures are never worth surfacing to a user.
  }
}

export async function cacheDel(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  try {
    await withTimeout(cacheRedis.del(...keys.map(cacheKey)), 500, "cache delete");
  } catch {
    // Fail open: a stale entry simply lives until its TTL expires.
  }
}

/**
 * Read-through cache with in-flight de-duplication: concurrent requests for
 * the same cold key share one database load instead of stampeding Postgres.
 */
export async function cached<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
  const hit = await cacheGetJson<T>(key);
  if (hit !== null) return hit;

  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const promise = (async () => {
    const value = await loader();
    await cacheSetJson(key, value, ttlSeconds);
    return value;
  })();
  inflight.set(key, promise);
  try {
    return await promise;
  } finally {
    inflight.delete(key);
  }
}

/**
 * Versioned cache namespaces. Bumping a namespace version orphans every key
 * under it (they expire by TTL), which is how list caches are invalidated
 * when the underlying rows change without tracking each individual key.
 */
function versionKey(namespace: string, userId: string) {
  return `...:${namespace}:${userId}:version`;
}

export async function cacheVersion(namespace: string, userId: string): Promise<string> {
  try {
    return (await withTimeout(cacheRedis.get(cacheKey(versionKey(namespace, userId))), 500, "cache version")) ?? "1";
  } catch {
    return "1";
  }
}

/** Invalidate every versioned entry for one user in a namespace. */
export async function bumpCacheVersion(namespace: string, userId: string): Promise<void> {
  try {
    const key = cacheKey(versionKey(namespace, userId));
    await withTimeout(cacheRedis.incr(key), 500, "cache version bump");
    await withTimeout(cacheRedis.expire(key, 24 * 60 * 60), 500, "cache version ttl");
  } catch {
    // Fail open.
  }
}

/** Cached read whose key rotates whenever `bumpCacheVersion` is called. */
export async function cachedVersioned<T>(
  namespace: string,
  userId: string,
  suffix: string,
  ttlSeconds: number,
  loader: () => Promise<T>
): Promise<T> {
  const version = await cacheVersion(namespace, userId);
  return cached(`${namespace}:${userId}:v${version}:${suffix}`, ttlSeconds, loader);
}
