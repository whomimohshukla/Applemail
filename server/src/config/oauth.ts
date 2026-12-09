import {
  discovery,
  type Configuration
} from "openid-client";
import { env } from "./env.js";

export type OAuthProvider = "google" | "linkedin";

const providers: Record<OAuthProvider, { issuer: string; clientId?: string; clientSecret?: string }> = {
  google: {
    issuer: "https://accounts.google.com",
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET
  },
  linkedin: {
    issuer: "https://www.linkedin.com/oauth",
    clientId: env.LINKEDIN_CLIENT_ID,
    clientSecret: env.LINKEDIN_CLIENT_SECRET
  }
};

const configurations = new Map<OAuthProvider, Promise<Configuration>>();

export function getOAuthConfiguration(provider: OAuthProvider): Promise<Configuration> {
  const settings = providers[provider];
  if (!settings.clientId || !settings.clientSecret) {
    throw new Error(`${provider} OAuth is not configured`);
  }

  let configuration = configurations.get(provider);
  if (!configuration) {
    // Fail fast instead of hanging on a slow/blocked authorization server,
    // but keep enough headroom for the token exchange after login.
    configuration = discovery(
      new URL(settings.issuer),
      settings.clientId,
      settings.clientSecret,
      undefined,
      { timeout: 30 }
    ).catch((error: unknown) => {
      // Do not cache a failed discovery promise forever; allow a retry next time.
      configurations.delete(provider);
      throw error;
    });
    configurations.set(provider, configuration);
  }
  return configuration;
}

export function getCallbackUrl(provider: OAuthProvider): string {
  return `${env.API_URL}/api/v1/auth/${provider}/callback`;
}

export function isOAuthProviderConfigured(provider: OAuthProvider): boolean {
  const settings = providers[provider];
  return Boolean(settings.clientId && settings.clientSecret);
}
