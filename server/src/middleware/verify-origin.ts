import type { RequestHandler } from "express";
import { env } from "../config/env.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function isLocalDevelopmentOrigin(origin: string) {
  try {
    const url = new URL(origin);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Defense-in-depth CSRF guard for cookie-authenticated state changes.
 *
 * `SameSite=Lax` already stops cross-site POSTs in modern browsers, and the
 * JSON content type forces a CORS preflight. This closes the remaining gap:
 * when a browser sends an Origin header for a state-changing request, it must
 * be the configured app origin. Native apps send no Origin header and are
 * unaffected; OAuth callbacks are GETs and therefore exempt.
 */
export const verifySameOrigin: RequestHandler = (req, res, next) => {
  if (SAFE_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.header("origin");
  if (!origin) {
    next();
    return;
  }

  let allowed: string;
  try {
    allowed = new URL(env.CLIENT_URL).origin;
  } catch {
    next(new Error("CLIENT_URL is not a valid URL."));
    return;
  }

  if (origin === allowed) {
    next();
    return;
  }

  // Local dev is commonly opened on 127.0.0.1 while CLIENT_URL says
  // localhost (or the reverse). Treat loopback http origins as equivalent
  // outside production only.
  if (env.NODE_ENV !== "production" && isLocalDevelopmentOrigin(origin)) {
    next();
    return;
  }

  res.status(403).json({ error: "This request did not come from the ApplyEmail app." });
};
