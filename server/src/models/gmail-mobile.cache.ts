import { cacheRedis } from "../config/redis.js";

const TTL_SECONDS = 10 * 60;

export type MobileGmailAuth = { userId: string };

function key(state: string) {
  return `applyemail:gmail-mobile:${state}`;
}

/**
 * A native app opens Gmail OAuth in the system browser, which has its own
 * cookie jar and therefore its own express-session. We cannot rely on the
 * session fields the web flow uses, so the pending user id is kept server-side
 * keyed by the OAuth state instead. It is single-use and expires in 10 minutes.
 */
export async function saveMobileGmailAuth(state: string, value: MobileGmailAuth) {
  await cacheRedis.set(key(state), JSON.stringify(value), "EX", TTL_SECONDS);
}

export async function takeMobileGmailAuth(state: string): Promise<MobileGmailAuth | null> {
  const raw = await cacheRedis.get(key(state));
  if (!raw) return null;
  await cacheRedis.del(key(state));
  try {
    const parsed = JSON.parse(raw) as MobileGmailAuth;
    return typeof parsed.userId === "string" && parsed.userId ? parsed : null;
  } catch {
    return null;
  }
}
