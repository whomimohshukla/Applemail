import { google } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import { env } from "../config/env.js";
import fs from "fs/promises";
import path from "path";

/**
 * Gmail API Integration Service
 * 
 * This service handles Gmail OAuth integration and email sending.
 * Supports:
 * - OAuth 2.0 authentication
 * - Sending emails with attachments
 * - Thread tracking
 * - Email status tracking
 */

export interface GmailCredentials {
  accessToken: string;
  refreshToken: string;
  expiryDate?: number;
}

export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
  html?: string;
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  attachments?: EmailAttachment[];
  threadId?: string;
}

export interface EmailAttachment {
  filename: string;
  content: Buffer | string;
  mimeType: string;
}

export class GmailError extends Error {
  constructor(
    public readonly code:
      | "INVALID_CREDENTIALS"
      | "TOKEN_EXPIRED"
      | "SEND_FAILED"
      | "QUOTA_EXCEEDED"
      | "NETWORK_ERROR"
      | "ATTACHMENT_ERROR",
    message: string
  ) {
    super(message);
    this.name = "GmailError";
  }
}

/**
 * Gmail reuses the Google sign-in callback because that redirect URI is the
 * one already registered on the existing Google OAuth client. Set
 * GMAIL_REDIRECT_URI to override it after registering a dedicated callback.
 */
export function getGmailRedirectUri(): string {
  return env.GMAIL_REDIRECT_URI ?? `${env.API_URL}/api/v1/auth/google/callback`;
}

/**
 * Create OAuth2 client for Gmail API
 */
function createOAuth2Client(
  credentials?: GmailCredentials,
  redirectUri: string = getGmailRedirectUri()
): OAuth2Client {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new GmailError(
      "INVALID_CREDENTIALS",
      "Gmail OAuth credentials not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in server/.env"
    );
  }

  const oauth2Client = new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    redirectUri
  );

  if (credentials) {
    oauth2Client.setCredentials({
      access_token: credentials.accessToken,
      refresh_token: credentials.refreshToken,
      expiry_date: credentials.expiryDate,
    });
  }

  return oauth2Client;
}

/**
 * Generate Gmail OAuth URL for user authorization
 */
export function getGmailAuthUrl(state?: string): string {
  const oauth2Client = createOAuth2Client();

  const scopes = [
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/gmail.modify",
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/userinfo.email",
  ];

  return oauth2Client.generateAuthUrl({
    access_type: "offline",
    scope: scopes,
    prompt: "consent",
    state,
  });
}

/**
 * Exchange authorization code for tokens
 */
export async function getGmailTokens(
  code: string,
  redirectUri: string = getGmailRedirectUri()
): Promise<{
  accessToken: string;
  refreshToken: string;
  expiryDate: number;
  email: string;
}> {
  const oauth2Client = createOAuth2Client(undefined, redirectUri);

  try {
    const { tokens } = await oauth2Client.getToken(code);

    if (!tokens.access_token || !tokens.refresh_token) {
      throw new GmailError(
        "INVALID_CREDENTIALS",
        "Failed to obtain Gmail access tokens"
      );
    }

    // Get user email
    oauth2Client.setCredentials(tokens);
    const oauth2 = google.oauth2({ version: "v2", auth: oauth2Client });
    const { data } = await oauth2.userinfo.get();

    if (!data.email) {
      throw new GmailError(
        "INVALID_CREDENTIALS",
        "Failed to retrieve user email from Gmail"
      );
    }

    return {
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiryDate: tokens.expiry_date || Date.now() + 3600 * 1000,
      email: data.email,
    };
  } catch (error: any) {
    if (error instanceof GmailError) throw error;
    throw new GmailError(
      "INVALID_CREDENTIALS",
      `Gmail authorization failed: ${error.message}`
    );
  }
}

/**
 * Refresh access token if expired
 */
export async function refreshGmailToken(refreshToken: string): Promise<{
  accessToken: string;
  expiryDate: number;
}> {
  const oauth2Client = createOAuth2Client({
    accessToken: "",
    refreshToken,
  });

  try {
    const { credentials } = await oauth2Client.refreshAccessToken();

    if (!credentials.access_token) {
      throw new GmailError(
        "TOKEN_EXPIRED",
        "Failed to refresh Gmail access token"
      );
    }

    return {
      accessToken: credentials.access_token,
      expiryDate: credentials.expiry_date || Date.now() + 3600 * 1000,
    };
  } catch (error: any) {
    throw new GmailError(
      "TOKEN_EXPIRED",
      `Failed to refresh Gmail token: ${error.message}`
    );
  }
}

/**
 * Create MIME message for Gmail API
 */
function headerValue(value: string) {
  return value.replace(/[\r\n]+/g, " ").trim();
}

/** RFC 2047 encode non-ASCII header values (subjects). */
function encodedHeader(value: string) {
  const clean = headerValue(value);
  return /^[\x20-\x7E]*$/.test(clean)
    ? clean
    : `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function base64Lines(value: string | Buffer) {
  const content = Buffer.isBuffer(value) ? value.toString("base64") : Buffer.from(value, "utf8").toString("base64");
  return content.match(/.{1,76}/g)?.join("\r\n") ?? content;
}

export function createMimeMessage(message: EmailMessage): string {
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  // Generic boundary names only — nothing in the MIME structure should
  // reveal which tool sent the message.
  const outerBoundary = `----=_Part_${stamp}_outer`;
  const altBoundary = `----=_Part_${stamp}_alt`;
  const hasAttachments = Boolean(message.attachments && message.attachments.length > 0);
  const hasHtml = typeof message.html === "string" && message.html.trim().length > 0;
  const lines: string[] = [];

  // Headers
  lines.push(`To: ${headerValue(message.to)}`);
  if (message.cc && message.cc.length > 0) {
    lines.push(`Cc: ${message.cc.map(headerValue).join(", ")}`);
  }
  if (message.bcc && message.bcc.length > 0) {
    lines.push(`Bcc: ${message.bcc.map(headerValue).join(", ")}`);
  }
  if (message.replyTo) {
    lines.push(`Reply-To: ${headerValue(message.replyTo)}`);
  }
  lines.push(`Subject: ${encodedHeader(message.subject)}`);
  lines.push("MIME-Version: 1.0");

  if (hasAttachments) {
    lines.push(`Content-Type: multipart/mixed; boundary="${outerBoundary}"`);
  } else if (hasHtml) {
    lines.push(`Content-Type: multipart/alternative; boundary="${altBoundary}"`);
  } else {
    lines.push("Content-Type: text/plain; charset=utf-8");
  }
  lines.push("");

  const alternativeLines = () => {
    const parts: string[] = [];
    parts.push(`--${altBoundary}`);
    parts.push("Content-Type: text/plain; charset=utf-8");
    parts.push("Content-Transfer-Encoding: base64");
    parts.push("");
    parts.push(base64Lines(message.body));
    parts.push(`--${altBoundary}`);
    parts.push("Content-Type: text/html; charset=utf-8");
    parts.push("Content-Transfer-Encoding: base64");
    parts.push("");
    parts.push(base64Lines(message.html ?? ""));
    parts.push(`--${altBoundary}--`);
    return parts;
  };

  if (hasAttachments) {
    lines.push(`--${outerBoundary}`);
    if (hasHtml) {
      lines.push(`Content-Type: multipart/alternative; boundary="${altBoundary}"`);
      lines.push("");
      lines.push(...alternativeLines());
    } else {
      lines.push("Content-Type: text/plain; charset=utf-8");
      lines.push("Content-Transfer-Encoding: base64");
      lines.push("");
      lines.push(base64Lines(message.body));
    }
    for (const attachment of message.attachments!) {
      const safeFilename = headerValue(attachment.filename).replace(/["\\]/g, "_");
      const disposition = /^[\x20-\x7E]+$/.test(safeFilename)
        ? `attachment; filename="${safeFilename}"`
        : `attachment; filename*=UTF-8''${encodeURIComponent(safeFilename)}`;
      lines.push(`--${outerBoundary}`);
      lines.push(`Content-Type: ${attachment.mimeType}`);
      lines.push("Content-Transfer-Encoding: base64");
      lines.push(`Content-Disposition: ${disposition}`);
      lines.push("");
      lines.push(base64Lines(attachment.content));
    }
    lines.push(`--${outerBoundary}--`);
  } else if (hasHtml) {
    lines.push(...alternativeLines());
  } else {
    lines.push(message.body);
  }

  return lines.join("\r\n");
}

/**
 * Send email via Gmail API
 */
export async function sendGmailMessage(
  credentials: GmailCredentials,
  message: EmailMessage
): Promise<{ messageId: string; threadId: string }> {
  const oauth2Client = createOAuth2Client(credentials);
  const gmail = google.gmail({ version: "v1", auth: oauth2Client });

  try {
    const mimeMessage = createMimeMessage(message);
    const encodedMessage = Buffer.from(mimeMessage)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    const request: any = {
      userId: "me",
      requestBody: {
        raw: encodedMessage,
      },
    };

    if (message.threadId) {
      request.requestBody.threadId = message.threadId;
    }

    const response = await gmail.users.messages.send(request);

    if (!response.data.id || !response.data.threadId) {
      throw new GmailError(
        "SEND_FAILED",
        "Gmail API did not return message ID"
      );
    }

    return {
      messageId: response.data.id,
      threadId: response.data.threadId,
    };
  } catch (error: any) {
    if (error instanceof GmailError) throw error;

    const detail =
      error?.response?.data?.error?.message ??
      error?.response?.data?.error_description ??
      error?.message ??
      "";

    if (error.code === 401) {
      throw new GmailError(
        "INVALID_CREDENTIALS",
        "Gmail credentials are invalid or expired. Reconnect Gmail in Settings."
      );
    }

    if (error.code === 403) {
      if (/Gmail API has not been used|accessNotConfigured|is disabled/i.test(detail)) {
        throw new GmailError(
          "SEND_FAILED",
          "The Gmail API is not enabled for this Google Cloud project. Enable the Gmail API, then reconnect Gmail."
        );
      }
      if (/insufficient|scope|permission/i.test(detail)) {
        throw new GmailError(
          "INVALID_CREDENTIALS",
          "Gmail permissions are missing. Reconnect Gmail and allow send and read access."
        );
      }
      throw new GmailError(
        "INVALID_CREDENTIALS",
        `Gmail rejected the request${detail ? `: ${detail}` : "."}`
      );
    }

    if (error.code === 429 || error.message?.includes("quota")) {
      throw new GmailError(
        "QUOTA_EXCEEDED",
        "Gmail API quota exceeded. Try again later"
      );
    }

    throw new GmailError(
      "SEND_FAILED",
      `Failed to send email via Gmail: ${detail || error.message}`
    );
  }
}

/**
 * Get message status from Gmail
 */
export async function getMessageStatus(
  credentials: GmailCredentials,
  messageId: string
): Promise<{
  id: string;
  threadId: string;
  labelIds: string[];
  snippet: string;
}> {
  const oauth2Client = createOAuth2Client(credentials);
  const gmail = google.gmail({ version: "v1", auth: oauth2Client });

  try {
    const response = await gmail.users.messages.get({
      userId: "me",
      id: messageId,
      format: "metadata",
      metadataHeaders: ["Subject", "To", "From"],
    });

    return {
      id: response.data.id!,
      threadId: response.data.threadId!,
      labelIds: response.data.labelIds || [],
      snippet: response.data.snippet || "",
    };
  } catch (error: any) {
    if (error.code === 401 || error.code === 403) {
      throw new GmailError(
        "INVALID_CREDENTIALS",
        "Gmail credentials are invalid or expired"
      );
    }

    throw new GmailError(
      "NETWORK_ERROR",
      `Failed to get message status: ${error.message}`
    );
  }
}

/**
 * List messages in a thread
 */
export async function getThread(
  credentials: GmailCredentials,
  threadId: string
): Promise<any[]> {
  const oauth2Client = createOAuth2Client(credentials);
  const gmail = google.gmail({ version: "v1", auth: oauth2Client });

  try {
    const response = await gmail.users.threads.get({
      userId: "me",
      id: threadId,
      format: "metadata",
    });

    return response.data.messages || [];
  } catch (error: any) {
    if (error.code === 401 || error.code === 403) {
      throw new GmailError(
        "INVALID_CREDENTIALS",
        "Gmail credentials are invalid or expired"
      );
    }

    throw new GmailError(
      "NETWORK_ERROR",
      `Failed to get thread: ${error.message}`
    );
  }
}

/**
 * Check if a thread has replies (for follow-up logic)
 */
export async function hasThreadReplies(
  credentials: GmailCredentials,
  threadId: string,
  originalMessageId: string
): Promise<boolean> {
  try {
    const messages = await getThread(credentials, threadId);
    return messages.length > 1 && messages.some(msg => msg.id !== originalMessageId);
  } catch (error) {
    console.error("Failed to check thread replies:", error);
    return false;
  }
}

function messageHeaderValue(headers: Array<{ name?: string | null; value?: string | null }> | undefined, name: string): string {
  const found = headers?.find((header) => header.name?.toLowerCase() === name.toLowerCase());
  return found?.value?.trim() ?? "";
}

function emailAddressOf(fromHeader: string): string {
  const angle = /<([^>]+)>/.exec(fromHeader);
  return (angle?.[1] ?? fromHeader).trim().toLowerCase();
}

function isAutomatedMail(headers: Array<{ name?: string | null; value?: string | null }> | undefined): boolean {
  // Vacation responders and mailing-list/bulk mail are not a human reply —
  // they must never cancel (or fake-cancel) a follow-up.
  if (messageHeaderValue(headers, "X-Autoreply") || messageHeaderValue(headers, "X-Automated-Reply")) return true;
  const submitted = messageHeaderValue(headers, "Auto-Submitted").toLowerCase();
  if (submitted && submitted !== "no") return true;
  const precedence = messageHeaderValue(headers, "Precedence").toLowerCase();
  if (["bulk", "junk", "list"].includes(precedence)) return true;
  if (messageHeaderValue(headers, "List-Id")) return true;
  return false;
}

/**
 * Did this recipient reply to us since the original email was sent?
 * Two independent signals, either is enough:
 *  1. Thread: any other message in the Gmail thread of the original send
 *     (covers normal Re: replies, including the user replying themselves).
 *  2. Sender: any later INBOX message actually From this exact address
 *     (covers replies that start a brand-new thread). Automated mail
 *     (vacation responders, lists, bulk) doesn't count as a reply.
 * Fails open (false) on Gmail errors, matching hasThreadReplies.
 */
export async function hasRecipientReplied(
  credentials: GmailCredentials,
  input: { threadId?: string | null; originalMessageId?: string | null; recipientEmail: string; since: Date }
): Promise<boolean> {
  const recipient = input.recipientEmail.trim().toLowerCase();
  try {
    if (input.threadId && input.originalMessageId) {
      try {
        const threadMessages = await getThread(credentials, input.threadId);
        if (threadMessages.some((msg) => msg.id !== input.originalMessageId)) return true;
      } catch {
        // Thread gone/unreadable (deleted mail, stale id) — fall through
        // to the sender check instead of giving up entirely.
      }
    }

    const oauth2Client = createOAuth2Client(credentials);
    const gmail = google.gmail({ version: "v1", auth: oauth2Client });
    const afterEpoch = Math.floor(input.since.getTime() / 1000);
    const list = await gmail.users.messages.list({
      userId: "me",
      q: `from:${recipient} after:${afterEpoch}`,
      maxResults: 5
    });
    for (const stub of list.data.messages ?? []) {
      if (!stub?.id || stub.id === input.originalMessageId) continue;
      const detail = await gmail.users.messages.get({
        userId: "me",
        id: stub.id,
        format: "metadata",
        metadataHeaders: ["From", "Auto-Submitted", "X-Autoreply", "X-Automated-Reply", "Precedence", "List-Id"]
      });
      const headers = detail.data.payload?.headers ?? [];
      if (emailAddressOf(messageHeaderValue(headers, "From")) !== recipient) continue;
      if (!(detail.data.labelIds ?? []).includes("INBOX")) continue;
      const receivedAt = Number(detail.data.internalDate ?? 0);
      if (receivedAt && receivedAt <= input.since.getTime()) continue;
      if (isAutomatedMail(headers)) continue;
      return true;
    }
    return false;
  } catch (error) {
    console.error("Failed to check recipient replies:", error);
    return false;
  }
}
