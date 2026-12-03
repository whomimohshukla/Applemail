import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma, sessionPool } from "./config/database.js";
import { closeEmailQueue, startEmailWorker } from "./services/email-queue.service.js";

let server: ReturnType<typeof app.listen> | undefined;
let shuttingDown = false;

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (server) {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
  }
  await Promise.all([
    closeEmailQueue(),
    prisma.$disconnect(),
    sessionPool.end()
  ]);
}

process.on("SIGINT", () => void shutdown().then(() => process.exit(0)));
process.on("SIGTERM", () => void shutdown().then(() => process.exit(0)));

void startEmailWorker()
  .then(() => {
    if (shuttingDown) return;
    server = app.listen(env.PORT, () => {
      console.log(`AppleMail API listening on http://localhost:${env.PORT}`);
    });
  })
  .catch((error: unknown) => {
    console.error("Could not start AppleMail email queue. Is local Redis running?", error);
    process.exitCode = 1;
    void shutdown();
  });
