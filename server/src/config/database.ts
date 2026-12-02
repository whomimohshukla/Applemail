import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { env } from "./env.js";

export const prisma = new PrismaClient();
export const sessionPool = new Pool({ connectionString: env.DATABASE_URL });
