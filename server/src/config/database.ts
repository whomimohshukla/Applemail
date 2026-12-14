import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { env } from "./env.js";

const sessionDatabaseUrl = new URL(env.DATABASE_URL);
const sslMode = sessionDatabaseUrl.searchParams.get("sslmode")?.toLowerCase();
if (sslMode && ["prefer", "require", "verify-ca"].includes(sslMode)) {
  sessionDatabaseUrl.searchParams.set("sslmode", "verify-full");
}

// The hosted Neon pooler accepts far fewer simultaneous connections than
// Prisma's CPU-based default (17 on this host) — excess connections just
// queue at the pooler. Cap the client pool near what the pooler can serve
// and give queued queries a bounded wait instead of hanging.
const prismaUrl = new URL(sessionDatabaseUrl.toString());
if (!prismaUrl.searchParams.has("connection_limit")) {
  prismaUrl.searchParams.set("connection_limit", "10");
}
if (!prismaUrl.searchParams.has("pool_timeout")) {
  prismaUrl.searchParams.set("pool_timeout", "20");
}

export const prisma = new PrismaClient({
  datasources: { db: { url: prismaUrl.toString() } }
});
export const sessionPool = new Pool({ connectionString: sessionDatabaseUrl.toString(), max: 5 });

// A transient network error on an idle pooled connection must not take down the
// whole API. Log it and let the pool discard the broken client.
sessionPool.on("error", (error) => {
  console.error("[db] idle PostgreSQL client error:", error.message);
});
