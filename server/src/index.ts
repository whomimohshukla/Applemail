import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma, sessionPool } from "./config/database.js";

const server = app.listen(env.PORT, () => {
  console.log(`AppleMail API listening on http://localhost:${env.PORT}`);
});

const shutdown = () => {
  server.close(() => {
    void Promise.all([prisma.$disconnect(), sessionPool.end()]).then(() => process.exit(0));
  });
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
