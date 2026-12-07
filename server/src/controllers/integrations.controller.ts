import type { RequestHandler } from "express";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { 
  getGmailAuthUrl, 
  getGmailTokens, 
  refreshGmailToken,
  GmailError 
} from "../services/gmail.service.js";
import { prisma } from "../config/database.js";
import { env } from "../config/env.js";

function safeReturnTo(value: unknown) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  return trimmed.slice(0, 500);
}

async function saveSession(req: Parameters<RequestHandler>[0]) {
  await new Promise<void>((resolve, reject) => {
    req.session.save((err) => (err ? reject(err) : resolve()));
  });
}

async function clearGmailSession(req: Parameters<RequestHandler>[0]) {
  delete req.session.gmailAuthUserId;
  delete req.session.gmailReturnTo;
  delete req.session.gmailAuthState;
  delete req.session.gmailAuthStartedAt;
  await saveSession(req);
}

/**
 * Initiate Gmail OAuth flow
 */
export const initiateGmailAuth: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    // Store user ID in session for callback
    req.session.gmailAuthUserId = userId;
    req.session.gmailAuthState = randomBytes(24).toString("base64url");
    req.session.gmailAuthStartedAt = Date.now();
    const returnTo = safeReturnTo(req.query.returnTo);
    if (returnTo) {
      req.session.gmailReturnTo = returnTo;
    } else {
      delete req.session.gmailReturnTo;
    }
    await saveSession(req);

    const authUrl = getGmailAuthUrl(req.session.gmailAuthState);

    res.json({
      success: true,
      authUrl,
    });
  } catch (error) {
    if (error instanceof GmailError) {
      res.status(400).json({ error: error.message });
      return;
    }
    next(error);
  }
};

/**
 * Finish a Gmail OAuth connection. Shared by the dedicated integrations
 * callback and the Google sign-in callback (the redirect URI registered on
 * the existing Google OAuth client).
 */
export const completeGmailConnection: RequestHandler = async (req, res) => {
  try {
    const { code, error, state } = req.query;

    const expectedState = req.session.gmailAuthState;
    if (expectedState && state !== expectedState) {
      await clearGmailSession(req);
      res.redirect(`${env.CLIENT_URL}/settings?error=gmail_state_mismatch`);
      return;
    }

    if (error) {
      await clearGmailSession(req);
      res.redirect(`${env.CLIENT_URL}/settings?error=gmail_auth_failed`);
      return;
    }

    if (!code || typeof code !== "string") {
      await clearGmailSession(req);
      res.redirect(`${env.CLIENT_URL}/settings?error=invalid_code`);
      return;
    }

    const userId = req.session.gmailAuthUserId;
    if (!userId) {
      res.redirect(`${env.CLIENT_URL}/settings?error=session_expired`);
      return;
    }

    // Exchange code for tokens
    const tokens = await getGmailTokens(code);

    // Save or update email account
    const existing = await prisma.emailAccount.findUnique({
      where: { userId },
    });

    if (existing) {
      await prisma.emailAccount.update({
        where: { userId },
        data: {
          provider: "gmail",
          email: tokens.email,
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          tokenExpiry: new Date(tokens.expiryDate),
          scope: [
            "https://www.googleapis.com/auth/gmail.send",
            "https://www.googleapis.com/auth/gmail.modify",
            "https://www.googleapis.com/auth/gmail.readonly",
          ],
          isActive: true,
        },
      });
    } else {
      await prisma.emailAccount.create({
        data: {
          userId,
          provider: "gmail",
          email: tokens.email,
          accessToken: tokens.accessToken,
          refreshToken: tokens.refreshToken,
          tokenExpiry: new Date(tokens.expiryDate),
          scope: [
            "https://www.googleapis.com/auth/gmail.send",
            "https://www.googleapis.com/auth/gmail.modify",
            "https://www.googleapis.com/auth/gmail.readonly",
          ],
          isActive: true,
        },
      });
    }

    // Clear session data
    const returnTo = req.session.gmailReturnTo;
    await clearGmailSession(req);

    res.redirect(returnTo ? `${env.CLIENT_URL}${returnTo}` : `${env.CLIENT_URL}/settings?success=gmail_connected`);
  } catch (error) {
    console.error("Gmail callback error:", error);
    res.redirect(`${env.CLIENT_URL}/settings?error=gmail_connection_failed`);
  }
};

/**
 * Handle Gmail OAuth callback (dedicated integrations route)
 */
export const handleGmailCallback: RequestHandler = completeGmailConnection;

/**
 * Get connected email account
 */
export const getEmailAccount: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const emailAccount = await prisma.emailAccount.findUnique({
      where: { userId },
      select: {
        id: true,
        provider: true,
        email: true,
        isActive: true,
        tokenExpiry: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!emailAccount) {
      res.json({ connected: false });
      return;
    }

    // Check if token is expired
    const isExpired = emailAccount.tokenExpiry 
      ? new Date() > emailAccount.tokenExpiry 
      : false;

    res.json({
      connected: true,
      account: {
        ...emailAccount,
        needsRefresh: isExpired,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Disconnect email account
 */
export const disconnectEmailAccount: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    await prisma.emailAccount.update({
      where: { userId },
      data: { isActive: false },
    });

    res.json({
      success: true,
      message: "Email account disconnected",
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get the user's saved ContactOut API key
 */
export const getContactOutKey: RequestHandler = async (req, res, next) => {
  try {
    const key = await prisma.apiCredit.findFirst({
      where: { userId: req.session.userId!, provider: "contactout", isActive: true },
      orderBy: { createdAt: "desc" }
    });
    res.json({ apiKey: key?.apiKey ?? null });
  } catch (error) {
    next(error);
  }
};

/**
 * Save or replace the user's ContactOut API key
 */
export const saveContactOutKey: RequestHandler = async (req, res, next) => {
  try {
    const input = z.object({ apiKey: z.string().trim().min(8).max(500) }).safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Enter a valid ContactOut API key." });
      return;
    }
    const userId = req.session.userId!;
    const existing = await prisma.apiCredit.findFirst({
      where: { userId, provider: "contactout" },
      orderBy: { createdAt: "desc" }
    });
    if (existing) {
      await prisma.apiCredit.update({
        where: { id: existing.id },
        data: { apiKey: input.data.apiKey, isActive: true }
      });
    } else {
      await prisma.apiCredit.create({
        data: {
          userId,
          provider: "contactout",
          apiKey: input.data.apiKey,
          credits: 0,
          creditsUsed: 0,
          isActive: true
        }
      });
    }
    res.json({ success: true, message: "ContactOut API key saved." });
  } catch (error) {
    next(error);
  }
};

/**
 * Refresh email account tokens
 */
export const refreshEmailTokens: RequestHandler = async (req, res, next) => {
  try {
    const userId = req.session.userId;
    if (!userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    const emailAccount = await prisma.emailAccount.findUnique({
      where: { userId },
    });

    if (!emailAccount || !emailAccount.refreshToken) {
      res.status(404).json({ error: "Email account not found or cannot refresh" });
      return;
    }

    const tokens = await refreshGmailToken(emailAccount.refreshToken);

    await prisma.emailAccount.update({
      where: { userId },
      data: {
        accessToken: tokens.accessToken,
        tokenExpiry: new Date(tokens.expiryDate),
      },
    });

    res.json({
      success: true,
      message: "Tokens refreshed successfully",
    });
  } catch (error) {
    if (error instanceof GmailError) {
      res.status(400).json({ error: error.message });
      return;
    }
    next(error);
  }
};
