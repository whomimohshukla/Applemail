import { randomBytes } from "node:crypto";
import type { RequestHandler } from "express";
import {
  authorizationCodeGrant,
  buildAuthorizationUrl,
  calculatePKCECodeChallenge,
  randomNonce,
  randomState
} from "openid-client";
import { env } from "../config/env.js";
import { getCallbackUrl, getOAuthConfiguration, type OAuthProvider } from "../config/oauth.js";
import { userModel } from "../models/user.model.js";

export const startOAuth: RequestHandler<{ provider: string }> = async (req, res, next) => {
  try {
    const provider = req.params.provider as OAuthProvider;
    if (provider !== "google" && provider !== "linkedin") {
      res.status(404).json({ error: "Sign-in provider not found" });
      return;
    }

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
    const provider = req.params.provider;
    if (provider !== "google" && provider !== "linkedin") {
      res.status(404).send("Sign-in provider not found.");
      return;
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

    await new Promise<void>((resolve, reject) => {
      req.session.regenerate((error) => (error ? reject(error) : resolve()));
    });
    req.session.userId = user.id;
    await new Promise<void>((resolve, reject) => {
      req.session.save((error) => (error ? reject(error) : resolve()));
    });
    res.redirect(env.CLIENT_URL);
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
    res.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        providers: user.identities.map((identity) => identity.provider)
      }
    });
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
