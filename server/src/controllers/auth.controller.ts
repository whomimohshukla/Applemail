import { randomBytes, randomInt, randomUUID } from "node:crypto";
import type { RequestHandler } from "express";
import { z } from "zod";
import {
  authorizationCodeGrant,
  buildAuthorizationUrl,
  calculatePKCECodeChallenge,
  randomNonce,
  randomState
} from "openid-client";
import { env } from "../config/env.js";
import { emailAuthCache, hashEmailCode } from "../models/email-auth.cache.js";
import { getCallbackUrl, getOAuthConfiguration, type OAuthProvider } from "../config/oauth.js";
import { completeGmailConnection } from "./integrations.controller.js";
import { userModel } from "../models/user.model.js";
import {
  getEmailDeliveryConfigurationError,
  isEmailDeliveryConfigured
} from "../services/email.service.js";
import { queueLoginNotification, queueVerificationEmail } from "../services/email-queue.service.js";

const emailCodeRequestSchema = z.object({
  intent: z.enum(["login", "signup"]),
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().email().max(254)
}).strict();

const emailCodeVerifySchema = z.object({
  email: z.string().trim().email().max(254),
  code: z.string().regex(/^\d{6}$/)
}).strict();

const oauthProviderSchema = z.enum(["google", "linkedin"]);

function toPublicUser(user: { id: string; email: string; name: string }, providers: string[]) {
  return { id: user.id, email: user.email, name: user.name, providers };
}

async function establishSession(req: Parameters<RequestHandler>[0], userId: string) {
  await new Promise<void>((resolve, reject) => {
    req.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
  req.session.userId = userId;
  await new Promise<void>((resolve, reject) => {
    req.session.save((error) => (error ? reject(error) : resolve()));
  });
}

function notifySuccessfulLogin(email: string, name: string, method: string) {
  if (!isEmailDeliveryConfigured()) {
    console.warn("AppleMail login notification was skipped because SMTP is not configured.");
    return;
  }
  void queueLoginNotification(email, name, method).catch((error: unknown) => {
    console.error("Could not queue AppleMail login notification email.", error);
  });
}

export const startOAuth: RequestHandler<{ provider: string }> = async (req, res, next) => {
  try {
    const parsedProvider = oauthProviderSchema.safeParse(req.params.provider);
    if (!parsedProvider.success) {
      res.status(404).json({ error: "Sign-in provider not found" });
      return;
    }
    const provider: OAuthProvider = parsedProvider.data;

    // A normal sign-in must not inherit a pending Gmail connection.
    delete req.session.gmailAuthUserId;
    delete req.session.gmailAuthState;
    delete req.session.gmailAuthStartedAt;
    delete req.session.gmailReturnTo;

    const configuration = await getOAuthConfiguration(provider);
    const codeVerifier = randomBytes(32).toString("base64url");
    const codeChallenge = await calculatePKCECodeChallenge(codeVerifier);
    const state = randomState();
    const nonce = randomNonce();

    req.session.oauth = { provider, state, nonce, codeVerifier };
    const url = buildAuthorizationUrl(configuration, {
      redirect_uri: getCallbackUrl(provider),
      scope: "openid profile email",
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      state,
      nonce
    });

    res.redirect(url.href);
  } catch (error) {
    next(error);
  }
};

export const finishOAuth: RequestHandler<{ provider: string }> = async (req, res, next) => {
  try {
    const parsedProvider = oauthProviderSchema.safeParse(req.params.provider);
    if (!parsedProvider.success) {
      res.status(404).send("Sign-in provider not found.");
      return;
    }
    const provider: OAuthProvider = parsedProvider.data;

    // Gmail reuses this callback because it is the redirect URI already
    // registered on the Google OAuth client. Hand the request to the Gmail
    // connector instead of treating it as a sign-in.
    if (provider === "google" && req.session.gmailAuthUserId) {
      const startedAt = req.session.gmailAuthStartedAt;
      if (typeof startedAt === "number" && Date.now() - startedAt < 15 * 60 * 1000) {
        await completeGmailConnection(req, res, next);
        return;
      }
      delete req.session.gmailAuthUserId;
      delete req.session.gmailAuthState;
      delete req.session.gmailAuthStartedAt;
    }

    const oauth = req.session.oauth;
    if (!oauth || oauth.provider !== provider) {
      res.status(400).send("Sign-in session expired. Please try again.");
      return;
    }
    delete req.session.oauth;

    const configuration = await getOAuthConfiguration(provider);
    const tokens = await authorizationCodeGrant(
      configuration,
      new URL(req.originalUrl, env.API_URL),
      {
        pkceCodeVerifier: oauth.codeVerifier,
        expectedState: oauth.state,
        expectedNonce: oauth.nonce
      }
    );

    const claims = tokens.claims();
    if (!claims) {
      res.status(403).send("The provider did not return valid sign-in details.");
      return;
    }
    const email = claims.email;
    if (
      typeof claims.sub !== "string" ||
      typeof email !== "string" ||
      claims.email_verified !== true
    ) {
      res.status(403).send("The provider did not return a verified email address.");
      return;
    }

    const claimName = claims.name;
    const givenName = claims.given_name;
    const familyName = claims.family_name;
    const name =
      (typeof claimName === "string" && claimName.trim()) ||
      [givenName, familyName].filter((part): part is string => typeof part === "string").join(" ").trim() ||
      email;

    const user = await userModel.findOrCreateFromOAuth({
      provider,
      providerAccountId: claims.sub,
      email: email.toLowerCase(),
      name
    });

    await establishSession(req, user.id);
    notifySuccessfulLogin(user.email, user.name, provider === "google" ? "Google" : "LinkedIn");
    res.redirect(env.CLIENT_URL);
  } catch (error) {
    next(error);
  }
};

export const sendEmailCode: RequestHandler = async (req, res, next) => {
  try {
    const input = emailCodeRequestSchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Enter a valid email address and the requested account details." });
      return;
    }
    if (input.data.intent === "signup" && !input.data.name) {
      res.status(400).json({ error: "Enter your name to create an account." });
      return;
    }
    if (!isEmailDeliveryConfigured()) {
      res.status(503).json({ error: `Email sign-in is not configured. ${getEmailDeliveryConfigurationError() ?? "Check SMTP settings in server/.env."}` });
      return;
    }

    const email = input.data.email.toLowerCase();
    const name = input.data.name?.trim() || email;
    const code = randomInt(100_000, 1_000_000).toString();
    const codeHash = hashEmailCode(email, code);
    const deliveryId = randomUUID();
    const created = await emailAuthCache.createChallenge({
      email,
      name,
      intent: input.data.intent,
      codeHash,
      deliveryId,
      code
    });

    if (!created) {
      res.status(429).json({ error: "Please wait a minute before requesting another code." });
      return;
    }

    try {
      await queueVerificationEmail(email, name, deliveryId);
    } catch (error) {
      await emailAuthCache.deleteChallenge(email, codeHash, deliveryId);
      console.error("Could not send AppleMail verification email.", error);
      res.status(503).json({ error: "We could not send your verification email. Check the email settings and try again." });
      return;
    }

    res.status(202).json({ message: "Your verification code is queued for delivery." });
  } catch (error) {
    next(error);
  }
};

export const verifyEmailCode: RequestHandler = async (req, res, next) => {
  try {
    const input = emailCodeVerifySchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Enter the email address and six-digit code." });
      return;
    }

    const email = input.data.email.toLowerCase();
    const submittedHash = hashEmailCode(email, input.data.code);
    const verification = await emailAuthCache.consumeChallenge(email, submittedHash);
    if (verification.status !== "verified") {
      res.status(400).json({ error: "That code is invalid or has expired. Request a new one and try again." });
      return;
    }

    const user = verification.intent === "signup"
      ? await userModel.findOrCreateFromVerifiedEmail(email, verification.name)
      : await userModel.findByEmail(email);
    if (!user) {
      res.status(400).json({ error: "That code is invalid or has expired. Request a new one and try again." });
      return;
    }

    await establishSession(req, user.id);
    notifySuccessfulLogin(user.email, user.name, "Email");
    res.json({ user: toPublicUser(user, ["email"]) });
  } catch (error) {
    next(error);
  }
};

export const getCurrentUser: RequestHandler = async (req, res, next) => {
  try {
    if (!req.session.userId) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    const user = await userModel.findById(req.session.userId);
    if (!user) {
      req.session.userId = undefined;
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    res.json({ user: toPublicUser(user, user.identities.map((identity) => identity.provider)) });
  } catch (error) {
    next(error);
  }
};

export const logout: RequestHandler = (req, res, next) => {
  req.session.destroy((error) => {
    if (error) {
      next(error);
      return;
    }
    res.clearCookie("applemail.sid");
    res.status(204).end();
  });
};
