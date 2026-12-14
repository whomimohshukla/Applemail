import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { cacheRedis, withTimeout } from "./redis.js";
import { sessionPool } from "./database.js";

const PgSession = connectPgSimple(session);
const pgStore = new PgSession({
  pool: sessionPool,
  createTableIfMissing: true,
  tableName: "user_sessions"
});

const REDIS_PREFIX = "applyemail:session:";
const DEFAULT_TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * Last-resort in-process tier. Session payloads are tiny (a userId plus
 * cookie metadata), so keeping the most recent ones in a bounded map means a
 * transient Redis restart or database/DNS hiccup does not turn every request
 * for an active session into a 500. Redis stays authoritative; this is only
 * consulted after a Redis miss and before Postgres.
 */
const MEMORY_LIMIT = 500;
const memory = new Map<string, { session: session.SessionData; expiresAt: number }>();

function memoryGet(sid: string): session.SessionData | null {
  const entry = memory.get(sid);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    memory.delete(sid);
    return null;
  }
  // Re-insert to keep the map ordered by recent use.
  memory.delete(sid);
  memory.set(sid, entry);
  return entry.session;
}

function memorySet(sid: string, sess: session.SessionData, ttlSeconds: number): void {
  if (memory.size >= MEMORY_LIMIT) {
    const oldest = memory.keys().next().value;
    if (oldest !== undefined) memory.delete(oldest);
  }
  memory.set(sid, { session: sess, expiresAt: Date.now() + ttlSeconds * 1000 });
}

/**
 * Read-through session store: Redis first, Postgres fallback.
 *
 * express-session asks the store for the session on EVERY authenticated
 * request. Backing that lookup with Postgres adds a full remote-database
 * round-trip (~250ms against the hosted Neon database) to every single API
 * call. This store serves repeat reads from local Redis instead, while
 * still writing through to Postgres on every change and falling back to
 * Postgres on a Redis miss — so existing signed-in sessions survive a Redis
 * flush and nobody is logged out by rolling this out.
 */
export class RedisPgSessionStore extends session.Store {
  override get(
    sid: string,
    callback: (error: unknown, session?: session.SessionData | null) => void
  ): void {
    void (async () => {
      try {
        const raw = await withTimeout(cacheRedis.get(REDIS_PREFIX + sid), 400, "session read");
        if (raw) {
          const sess = JSON.parse(raw) as session.SessionData;
          memorySet(sid, sess, ttlSecondsFor(sess));
          callback(null, sess);
          return;
        }
      } catch {
        // Redis unavailable: fall through to the in-process copy, then Postgres.
      }
      const remembered = memoryGet(sid);
      if (remembered) {
        callback(null, remembered);
        return;
      }
      pgStore.get(sid, (error, sess) => {
        if (!error && sess) {
          const ttl = ttlSecondsFor(sess);
          memorySet(sid, sess, ttl);
          void this.writeRedis(sid, sess);
        }
        callback(error, sess ?? null);
      });
    })();
  }

  override set(
    sid: string,
    sess: session.SessionData,
    callback?: (error?: unknown) => void
  ): void {
    const ttl = ttlSecondsFor(sess);
    memorySet(sid, sess, ttl);
    void (async () => {
      try {
        await withTimeout(cacheRedis.set(REDIS_PREFIX + sid, JSON.stringify(sess), "EX", ttl), 500, "session write");
      } catch {
        // The Postgres copy remains authoritative.
      }
    })();
    pgStore.set(sid, sess, callback as never);
  }

  override destroy(sid: string, callback?: (error?: unknown) => void): void {
    memory.delete(sid);
    void (async () => {
      try {
        await withTimeout(cacheRedis.del(REDIS_PREFIX + sid), 500, "session delete");
      } catch {
        // Postgres destroy below is authoritative.
      }
    })();
    pgStore.destroy(sid, callback as never);
  }

  override touch(
    sid: string,
    sess: session.SessionData,
    callback?: (error?: unknown) => void
  ): void {
    // express-session touches the store on (nearly) every request to extend
    // the expiry. Touching Postgres here would put a remote write round-trip
    // back on the hot path — the whole reason for the Redis layer — so only
    // the Redis copy is extended. The Postgres copy is refreshed on every
    // session write (login, profile changes) and only serves as a fallback.
    void (async () => {
      const ttl = ttlSecondsFor(sess);
      const remembered = memory.get(sid);
      if (remembered) {
        remembered.expiresAt = Date.now() + ttl * 1000;
      }
      try {
        // `expire` returns 0 when the key is gone (for example after a Redis
        // restart), so write the payload back instead of losing the fast path.
        const extended = await withTimeout(cacheRedis.expire(REDIS_PREFIX + sid, ttl), 500, "session touch");
        if (!extended) {
          await this.writeRedis(sid, sess);
        }
      } catch {
        // Nothing authoritative is lost: Postgres still holds the session.
      }
      callback?.(null);
    })();
  }

  private async writeRedis(sid: string, sess: session.SessionData): Promise<void> {
    try {
      await withTimeout(cacheRedis.set(REDIS_PREFIX + sid, JSON.stringify(sess), "EX", ttlSecondsFor(sess)), 500, "session cache");
    } catch {
      // The Postgres copy remains authoritative.
    }
  }
}

function ttlSecondsFor(sess: session.SessionData): number {
  const maxAge = sess?.cookie?.maxAge ?? sess?.cookie?.originalMaxAge;
  const seconds = typeof maxAge === "number" && maxAge > 0
    ? Math.floor(maxAge / 1000)
    : DEFAULT_TTL_SECONDS;
  return Math.max(60, seconds);
}
