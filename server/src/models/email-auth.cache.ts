import { createHash, createHmac } from "node:crypto";
import { cacheRedis } from "../config/redis.js";
import { env } from "../config/env.js";

const challengeLifetimeSeconds = 10 * 60;
const resendCooldownSeconds = 60;
const maxAttempts = 5;

const createChallengeScript = `
  if redis.call("SET", KEYS[2], "1", "EX", ARGV[1], "NX") == false then
    return 0
  end
  redis.call("HSET", KEYS[1],
    "codeHash", ARGV[2],
    "name", ARGV[3],
    "intent", ARGV[4],
    "attempts", "0")
  redis.call("EXPIRE", KEYS[1], ARGV[5])
  redis.call("SET", KEYS[3], ARGV[6], "EX", ARGV[5])
  return 1
`;

const consumeChallengeScript = `
  if redis.call("EXISTS", KEYS[1]) == 0 then
    return {"expired"}
  end
  local attempts = tonumber(redis.call("HGET", KEYS[1], "attempts") or "0")
  if attempts >= tonumber(ARGV[2]) then
    redis.call("DEL", KEYS[1], KEYS[2])
    return {"locked"}
  end
  local expectedHash = redis.call("HGET", KEYS[1], "codeHash")
  if expectedHash ~= ARGV[1] then
    attempts = redis.call("HINCRBY", KEYS[1], "attempts", 1)
    if attempts >= tonumber(ARGV[2]) then
      redis.call("DEL", KEYS[1], KEYS[2])
      return {"locked"}
    end
    return {"invalid"}
  end
  local name = redis.call("HGET", KEYS[1], "name")
  local intent = redis.call("HGET", KEYS[1], "intent")
  redis.call("DEL", KEYS[1], KEYS[2])
  return {"verified", name, intent}
`;

export type EmailAuthIntent = "login" | "signup";

export function hashEmailCode(email: string, code: string) {
  return createHmac("sha256", env.SESSION_SECRET).update(`${email}:${code}`).digest("hex");
}

export const emailAuthCache = {
  async createChallenge(input: {
    email: string;
    name: string;
    intent: EmailAuthIntent;
    codeHash: string;
    deliveryId: string;
    code: string;
  }) {
    const [challengeKey, cooldownKey] = getKeys(input.email);
    const created = await cacheRedis.eval(
      createChallengeScript,
      3,
      challengeKey,
      cooldownKey,
      getDeliveryCodeKey(input.deliveryId),
      String(resendCooldownSeconds),
      input.codeHash,
      input.name,
      input.intent,
      String(challengeLifetimeSeconds),
      input.code
    );
    return Number(created) === 1;
  },

  async consumeChallenge(email: string, codeHash: string) {
    const [challengeKey, cooldownKey] = getKeys(email);
    const result = await cacheRedis.eval(
      consumeChallengeScript,
      2,
      challengeKey,
      cooldownKey,
      codeHash,
      String(maxAttempts)
    );
    if (!Array.isArray(result)) {
      throw new Error("Redis returned an invalid email verification result.");
    }

    const [status, name, intent] = result.map(String);
    if (status !== "verified") {
      return { status } as const;
    }
    if (intent !== "login" && intent !== "signup") {
      throw new Error("Redis returned an invalid email verification intent.");
    }
    return { status, name, intent } as const;
  },

  async isChallengeCurrent(email: string, codeHash: string) {
    const [challengeKey] = getKeys(email);
    return await cacheRedis.hget(challengeKey, "codeHash") === codeHash;
  },

  async deleteChallenge(email: string, codeHash: string, deliveryId: string) {
    const [challengeKey, cooldownKey] = getKeys(email);
    await cacheRedis.eval(
      `
        if redis.call("HGET", KEYS[1], "codeHash") == ARGV[1] then
          redis.call("DEL", KEYS[1], KEYS[2], KEYS[3])
        end
        return 1
      `,
      3,
      challengeKey,
      cooldownKey,
      getDeliveryCodeKey(deliveryId),
      codeHash
    );
  }
};

function getKeys(email: string): [string, string] {
  const digest = createHash("sha256").update(email).digest("hex");
  return [`applyemail:email-otp:${digest}`, `applyemail:email-otp-cooldown:${digest}`];
}

function getDeliveryCodeKey(deliveryId: string) {
  return `applyemail:verification-email:${deliveryId}`;
}
