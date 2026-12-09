import { Redis } from "ioredis";
import { env } from "./env.js";

export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
  lazyConnect: true
});

redis.on("error", (error: Error) => {
  console.error("ApplyEmail Redis connection error.", error);
});
