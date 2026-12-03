import { randomUUID } from "node:crypto";
import { Queue, Worker, type Job } from "bullmq";
import { redis } from "../config/redis.js";
import { emailAuthCache, hashEmailCode } from "../models/email-auth.cache.js";
import {
  deliverEmailVerificationCode,
  deliverLoginNotification
} from "./email.service.js";

type EmailJob =
  | { type: "verification"; email: string; name: string; deliveryId: string }
  | { type: "login-notification"; email: string; name: string; method: string };

const queueName = "email";
const prefix = "applemail";
const queueConnection = redis.duplicate();

const emailQueue = new Queue<EmailJob>(queueName, {
  connection: queueConnection,
  prefix,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 1_000 },
    removeOnComplete: 1_000,
    removeOnFail: 2_000
  }
});

let worker: Worker<EmailJob> | undefined;

emailQueue.on("error", (error) => {
  console.error("AppleMail email queue error.", error);
});

export async function queueVerificationEmail(email: string, name: string, code: string) {
  const deliveryId = randomUUID();
  const codeKey = `applemail:verification-email:${deliveryId}`;
  await redis.set(codeKey, code, "EX", 10 * 60);
  try {
    const job = await emailQueue.add("verification", {
      type: "verification",
      email,
      name,
      deliveryId
    });
    return job.id;
  } catch (error) {
    await redis.del(codeKey);
    throw error;
  }
}

export async function queueLoginNotification(email: string, name: string, method: string) {
  await emailQueue.add("login-notification", {
    type: "login-notification",
    email,
    name,
    method
  });
}

async function deliver(job: Job<EmailJob>) {
  if (job.data.type === "verification") {
    const codeKey = `applemail:verification-email:${job.data.deliveryId}`;
    const code = await redis.get(codeKey);
    if (!code) {
      throw new Error("The queued verification code has expired.");
    }
    if (!await emailAuthCache.isChallengeCurrent(job.data.email, hashEmailCode(job.data.email, code))) {
      await redis.del(codeKey);
      return;
    }
    await deliverEmailVerificationCode(job.data.email, job.data.name, code);
    await redis.del(codeKey);
    return;
  }
  await deliverLoginNotification(job.data.email, job.data.name, job.data.method);
}

export async function startEmailWorker() {
  // Redis can begin connecting as soon as the rate-limit store issues a command.
  // PING waits for that connection instead of calling connect() a second time.
  await redis.ping();
  worker = new Worker<EmailJob>(queueName, deliver, {
    connection: redis.duplicate(),
    prefix,
    concurrency: 5
  });
  worker.on("failed", (job, error) => {
    console.error(`AppleMail email job ${job?.id ?? "unknown"} failed.`, error);
    if (job?.data.type === "verification" && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      void redis.del(`applemail:verification-email:${job.data.deliveryId}`).catch((cleanupError: unknown) => {
        console.error("Could not remove expired AppleMail verification delivery data.", cleanupError);
      });
    }
  });
  worker.on("error", (error) => {
    console.error("AppleMail email worker error.", error);
  });
  await worker.waitUntilReady();
}

export async function closeEmailQueue() {
  const closeMainRedis = redis.status === "ready"
    ? redis.quit()
    : Promise.resolve(redis.disconnect());
  await Promise.all([
    worker?.close(),
    emailQueue.close(),
    closeMainRedis
  ]);
}
