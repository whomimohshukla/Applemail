import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import { getSessionCookie } from "./session";

/**
 * The mobile app talks to the exact same Express API as the web app.
 * On web the browser handles the httpOnly session cookie. On native we replay
 * the signed cookie the API handed us at sign-in (see api/session.ts).
 */
function defaultOrigin() {
  // Android emulators cannot reach the host's localhost directly.
  if (Platform.OS === "android") return "http://10.0.2.2:4000";
  return "http://localhost:4000";
}

export const API_ORIGIN = (process.env.EXPO_PUBLIC_API_URL?.trim() || defaultOrigin()).replace(/\/+$/, "");
export const API_BASE = `${API_ORIGIN}/api/v1`;
export const WEB_ORIGIN = (process.env.EXPO_PUBLIC_WEB_URL?.trim() || "http://localhost:5173").replace(/\/+$/, "");
export const IS_WEB = Platform.OS === "web";

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isPremiumRequired() {
    return this.status === 402 || this.code === "PREMIUM_REQUIRED";
  }

  get isAuthError() {
    return this.status === 401;
  }

  get isOffline() {
    return this.status === 0;
  }
}

type UnauthorizedHandler = () => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

/** AuthProvider registers here so any 401 sends the app back to sign-in. */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  unauthorizedHandler = handler;
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  /** Milliseconds. AI endpoints get a much larger budget. */
  timeoutMs?: number;
  /** Internal: skip the global 401 handler (used while bootstrapping). */
  silentAuth?: boolean;
};

export const TIMEOUT = {
  short: 15_000,
  normal: 45_000,
  ai: 300_000,
  research: 420_000
} as const;

export function parsePayload(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Headers shared by JSON requests and the binary resume upload. */
export async function requestHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "X-Client-Platform": "mobile", ...extra };
  if (!IS_WEB) {
    const cookie = await getSessionCookie();
    if (cookie) headers.Cookie = cookie;
  }
  return headers;
}

function toApiError(status: number, payload: unknown, fallback: string) {
  const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  const message = (typeof record?.error === "string" && record.error) || fallback;
  const code = typeof record?.code === "string" ? record.code : undefined;
  return new ApiError(message, status, code, record ?? payload);
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, signal, timeoutMs = TIMEOUT.normal, silentAuth = false } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const abortFromCaller = () => controller.abort();
  signal?.addEventListener("abort", abortFromCaller);

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: IS_WEB ? "include" : "omit",
      headers: await requestHeaders(body === undefined ? {} : { "Content-Type": "application/json" }),
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal
    });

    const text = await response.text();
    const payload = parsePayload(text);

    if (!response.ok) {
      if (response.status === 401 && !silentAuth) unauthorizedHandler?.();
      throw toApiError(
        response.status,
        payload,
        response.status === 0 ? "Can't reach the ApplyEmail server." : "Something went wrong. Please try again."
      );
    }

    return payload as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw new ApiError(
        timeoutMs >= TIMEOUT.ai
          ? "This is taking longer than usual. The work may still finish — pull to refresh in a moment."
          : "The request timed out. Check your connection and try again.",
        0
      );
    }
    throw new ApiError(
      `Can't reach the ApplyEmail server at ${API_ORIGIN}. Check the API URL and that the server is running.`,
      0
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abortFromCaller);
  }
}

export const api = {
  get: <T>(path: string, timeoutMs?: number) => request<T>(path, { timeoutMs }),
  post: <T>(path: string, body?: unknown, timeoutMs?: number) => request<T>(path, { method: "POST", body, timeoutMs }),
  put: <T>(path: string, body?: unknown, timeoutMs?: number) => request<T>(path, { method: "PUT", body, timeoutMs }),
  patch: <T>(path: string, body?: unknown, timeoutMs?: number) => request<T>(path, { method: "PATCH", body, timeoutMs }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" })
};

/** `me` is called while bootstrapping, so its 401 must not trigger a redirect loop. */
export function meRequest<T>() {
  return request<T>("/auth/me", { timeoutMs: TIMEOUT.short, silentAuth: true });
}

/** Human-readable error message with a premium-aware fallback. */
export function errorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

export type ResumeAsset = {
  uri: string;
  name: string;
  mimeType?: string | null;
  size?: number | null;
};

/**
 * Resume upload is a raw binary body with headers (not multipart), exactly like
 * the web client. `uploadAsync` streams the file without loading it into JS memory.
 */
export async function uploadResumeFile<T>(asset: ResumeAsset, modelId: string): Promise<T> {
  const lower = asset.name.toLowerCase();
  const mime = lower.endsWith(".pdf")
    ? "application/pdf"
    : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

  const headers = await requestHeaders({
    "Content-Type": mime,
    "X-Resume-Name": encodeURIComponent(asset.name),
    "X-AI-Model": modelId
  });

  try {
    if (IS_WEB) {
      const response = await fetch(asset.uri);
      const blob = await response.blob();
      const result = await fetch(`${API_BASE}/research/resume`, {
        method: "POST",
        credentials: "include",
        headers,
        body: blob
      });
      const payload = parsePayload(await result.text());
      if (!result.ok) {
        if (result.status === 401) unauthorizedHandler?.();
        throw toApiError(result.status, payload, "Could not read that resume.");
      }
      return payload as T;
    }

    const upload = await FileSystem.uploadAsync(`${API_BASE}/research/resume`, asset.uri, {
      httpMethod: "POST",
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers
    });
    const payload = parsePayload(upload.body);
    if (upload.status < 200 || upload.status >= 300) {
      if (upload.status === 401) unauthorizedHandler?.();
      throw toApiError(upload.status, payload, "Could not read that resume.");
    }
    return payload as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("Could not upload that resume. Check your connection and try again.", 0);
  }
}
