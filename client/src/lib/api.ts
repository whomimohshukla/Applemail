const api = "/api/v1";

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${api}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers
    }
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    // Return rejected promise for 401 so callers can handle auth errors gracefully
    if (response.status === 401) {
      const error = new Error(body?.error ?? "Authentication required") as Error & { response?: unknown; status?: number };
      error.response = response;
      error.status = 401;
      return Promise.reject(error);
    }
    throw new Error(body?.error ?? "Something went wrong. Please try again.");
  }

  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export async function uploadFile<T>(path: string, file: File, modelId: string): Promise<T> {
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
}

export const authUrl = (provider: "google" | "linkedin") => `${api}/auth/${provider}`;

/** Connect another sign-in provider to the account that is already signed in. */
export const linkAuthUrl = (provider: "google" | "linkedin") =>
  `${api}/auth/${provider}?link=1&returnTo=/settings`;
