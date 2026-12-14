import { startGlobalLoading, stopGlobalLoading } from "./feedback.js";

const api = "/api/v1";

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // Every API call drives the whole-site loader bar (see ToastProvider),
  // so buttons never need their own spinners for server work.
  startGlobalLoading();
  try {
  const response = await fetch(`${api}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers
    }
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null) as {
      error?: string;
      code?: string;
      details?: unknown;
    } | null;
    const error = new Error(body?.error ?? "Something went wrong. Please try again.") as Error & {
      response?: unknown;
      status?: number;
      code?: string;
      details?: unknown;
    };
    error.response = response;
    error.status = response.status;
    error.code = body?.code;
    error.details = body?.details;
    throw error;
  }

  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
  } finally {
    stopGlobalLoading();
  }
}

export async function uploadFile<T>(path: string, file: File, modelId: string): Promise<T> {
  startGlobalLoading();
  try {
    const fileType = file.type || (file.name.toLowerCase().endsWith(".pdf")
      ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    const response = await fetch(`${api}${path}`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": fileType,
        "X-Resume-Name": encodeURIComponent(file.name),
        "X-AI-Model": modelId
      },
      body: file
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null) as { error?: string } | null;
      throw new Error(body?.error ?? "Could not process this file. Please try again.");
    }
    return response.json() as Promise<T>;
  } finally {
    stopGlobalLoading();
  }
}

export const authUrl = (provider: "google" | "linkedin") => `${api}/auth/${provider}`;

/** Connect another sign-in provider to the account that is already signed in. */
export const linkAuthUrl = (provider: "google" | "linkedin") =>
  `${api}/auth/${provider}?link=1&returnTo=/settings`;
