import type { Request } from "express";
import { rateLimit } from "express-rate-limit";
import { RedisStore } from "rate-limit-redis";
import { redis } from "../config/redis.js";

function isRedisReply(
  value: unknown
): value is boolean | number | string | Array<boolean | number | string> {
  return typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "string" ||
    (Array.isArray(value) && value.every((item) =>
      typeof item === "boolean" || typeof item === "number" || typeof item === "string"
    ));
}

function createRateLimiter(
  prefix: string,
  windowMs: number,
  limit: number,
  message: string,
  skip?: (req: Request) => boolean
) {
  return rateLimit({
    windowMs,
    limit,
    skip,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    store: new RedisStore({
      prefix: `applyemail:rate-limit:${prefix}:`,
      sendCommand: async (...args) => {
        const reply: unknown = await redis.call(args[0]!, args.slice(1));
        if (!isRedisReply(reply)) {
          throw new Error("Redis returned an invalid rate-limit response.");
        }
        return reply;
      }
    }),
    handler: (_req, res) => {
      res.status(429).json({ error: message });
    }
  });
}

export const apiRateLimiter = createRateLimiter(
  "api",
  15 * 60 * 1000,
  120,
  "Too many requests. Please try again later.",
  (req) =>
    req.path === "/health" ||
    /^\/auth\/(?:email\/(?:code|verify)|(?:google|linkedin)(?:\/callback)?)$/.test(req.path)
);

export const oauthRateLimiter = createRateLimiter(
  "oauth",
  15 * 60 * 1000,
  30,
  "Too many sign-in requests. Please try again later."
);

export const emailCodeRateLimiter = createRateLimiter(
  "email-code",
  15 * 60 * 1000,
  5,
  "Too many verification code requests. Please try again later."
);

export const emailVerifyRateLimiter = createRateLimiter(
  "email-verify",
  15 * 60 * 1000,
  10,
  "Too many verification attempts. Please try again later."
);

export const resumeUploadRateLimiter = createRateLimiter(
  "resume-upload",
  60 * 60 * 1000,
  5,
  "Too many resume uploads. Please wait before trying again."
);

export const researchRateLimiter = createRateLimiter(
  "research",
  15 * 60 * 1000,
  3,
  "Too many research runs. Please try again later."
);

export const outreachRateLimiter = createRateLimiter(
  "outreach",
  15 * 60 * 1000,
  30,
  "Too many outreach actions. Please wait a moment and try again."
);

export const assistantRateLimiter = createRateLimiter(
  "assistant",
  15 * 60 * 1000,
  40,
  "Too many assistant messages. Please wait a moment and try again."
);
