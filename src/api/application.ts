import { API_BASE_URL, requireEnv } from "../env.js";

const REFRESH_MARGIN_MS = 60_000;

let cached: { token: string; expiresAt: number } | null = null;

export function applicationId(): string {
  return requireEnv("ACCSABER_CLIENT_ID");
}

export async function applicationToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now()) {
    return cached.token;
  }
  const res = await fetch(`${API_BASE_URL}/oauth/token`, {
    method: "POST",
    headers: { Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: applicationId(),
      client_secret: requireEnv("ACCSABER_CLIENT_SECRET"),
    }),
  });
  if (!res.ok) {
    throw new Error(`AccSaber refused the application login: ${res.status}`);
  }
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cached = {
    token: body.access_token,
    expiresAt: Date.now() + body.expires_in * 1000 - REFRESH_MARGIN_MS,
  };
  return cached.token;
}
