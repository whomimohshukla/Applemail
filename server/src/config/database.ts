import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { env } from "./env.js";

const sessionDatabaseUrl = new URL(env.DATABASE_URL);
const sslMode = sessionDatabaseUrl.searchParams.get("sslmode")?.toLowerCase();
if (sslMode && ["prefer", "require", "verify-ca"].includes(sslMode)) {
  sessionDatabaseUrl.searchParams.set("sslmode", "verify-full");
}

export const prisma = new PrismaClient();
export const sessionPool = new Pool({ connectionString: sessionDatabaseUrl.toString() });

// A transient network error on an idle pooled connection must not take down the
// whole API. Log it and let the pool discard the broken client.
sessionPool.on("error", (error) => {
  console.error("[db] idle PostgreSQL client error:", error.message);
});
