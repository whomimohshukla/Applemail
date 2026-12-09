import "express-session";

declare module "express-session" {
  interface SessionData {
    userId?: string;
    gmailAuthUserId?: string;
    gmailReturnTo?: string;
    gmailAuthState?: string;
    gmailAuthStartedAt?: number;
    oauth?: {
      provider: "google" | "linkedin";
      state: string;
      nonce: string;
      codeVerifier: string;
      returnTo?: string;
      linkUserId?: string;
    };
  }
}
