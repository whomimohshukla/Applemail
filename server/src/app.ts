import connectPgSimple from "connect-pg-simple";
import cors from "cors";
import express from "express";
import session from "express-session";
import helmet from "helmet";
import { env } from "./config/env.js";
import { sessionPool } from "./config/database.js";
import { apiRateLimiter } from "./middleware/rate-limit.js";
import { authRouter } from "./routes/auth.routes.js";
import { researchRouter } from "./routes/research.routes.js";
import { userRouter } from "./routes/user.routes.js";
import { contactsRouter } from "./routes/contacts.routes.js";
import { campaignsRouter } from "./routes/campaigns.routes.js";
import { integrationsRouter } from "./routes/integrations.routes.js";
import { billingRouter } from "./routes/billing.routes.js";
import { assistantRouter } from "./routes/assistant.routes.js";

const app = express();
const PgSession = connectPgSimple(session);

function isLocalDevelopmentOrigin(origin: string) {
  try {
    const url = new URL(origin);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

app.set("trust proxy", env.NODE_ENV === "production" ? 1 : false);
app.use(helmet());
app.use(cors({
  origin: (origin, callback) => {
    const allowed = !origin ||
      origin === env.CLIENT_URL ||
      (env.NODE_ENV !== "production" && isLocalDevelopmentOrigin(origin));
    callback(null, allowed);
  },
  credentials: true
}));
app.use("/api/v1", apiRateLimiter);
app.use(
  "/api/v1",
  (req, res, next) => {
    const startedAt = Date.now();
    res.on("finish", () => {
      console.log(`[api] ${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - startedAt}ms`);
    });
    next();
  }
);
app.use(express.json({ limit: "16kb" }));
app.use(
  session({
    name: "applyemail.sid",
    store: new PgSession({
      pool: sessionPool,
      createTableIfMissing: true,
      tableName: "user_sessions"
    }),
    secret: env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000
    }
  })
);

app.get("/api/v1/health", (_req, res) => {
  res.json({ status: "ok" });
});
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/research", researchRouter);
app.use("/api/v1/users", userRouter);
app.use("/api/v1/contacts", contactsRouter);
app.use("/api/v1/campaigns", campaignsRouter);
app.use("/api/v1/integrations", integrationsRouter);
app.use("/api/v1/billing", billingRouter);
app.use("/api/v1/assistant", assistantRouter);
app.use((_req, res) => {
  res.status(404).json({ error: "Route not found" });
});
app.use((error: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error(`[api] ${req.method} ${req.originalUrl} error`, error);
  if (res.headersSent) {
    next(error);
    return;
  }
  if (typeof error === "object" && error !== null && "status" in error && error.status === 413) {
    res.status(413).json({ error: "Resume files must be 8 MB or smaller." });
    return;
  }
  res.status(500).json({ error: "An unexpected server error occurred" });
});

export { app };
