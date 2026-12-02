import "express-session";

declare module "express-session" {
  interface SessionData {
    userId?: string;
    oauth?: {
      provider: "google" | "linkedin";
      state: string;
      nonce: string;
      codeVerifier: string;
    };
  }
}
