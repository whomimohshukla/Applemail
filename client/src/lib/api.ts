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
    throw new Error(body?.error ?? "Something went wrong. Please try again.");
  }

  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export const authUrl = (provider: "google" | "linkedin") => `${api}/auth/${provider}`;
