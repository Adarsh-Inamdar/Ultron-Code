import "server-only";
import { google } from "googleapis";
import { decryptSecret, encryptSecret } from "@/lib/security";
import { getSupabaseAdmin } from "@/lib/supabase";

export const BASE_GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/calendar.events",
];

export const UPLOAD_SCOPE = "https://www.googleapis.com/auth/youtube.upload";
export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
];

export interface StoredGoogleToken {
  email: string;
  refreshToken: string;
  scopes: string[];
}

// In-memory fallback when Supabase isn't configured (single-user personal server)
let memoryToken: StoredGoogleToken | null = null;

export function isGoogleAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim() &&
      process.env.AUTH_SECRET?.trim() &&
      process.env.ALLOWED_EMAIL?.trim(),
  );
}

export async function saveGoogleRefreshToken(email: string, refreshToken: string, scopes: string[]) {
  const mergedScopes = Array.from(new Set([...(memoryToken?.scopes ?? []), ...scopes].filter(Boolean)));
  memoryToken = { email, refreshToken, scopes: mergedScopes };

  const sb = getSupabaseAdmin();
  if (!sb) return;

  try {
    const { data: existing } = await sb.from("oauth_tokens").select("scopes").eq("email", email).maybeSingle();
    const allScopes = Array.from(new Set([...(existing?.scopes ?? []), ...mergedScopes]));
    await sb.from("oauth_tokens").upsert({
      email,
      encrypted_refresh_token: encryptSecret(refreshToken),
      scopes: allScopes,
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error("Failed to persist encrypted Google token:", err);
  }
}

export async function getStoredGoogleToken(sessionFallback?: {
  email?: string | null;
  encryptedRefreshToken?: string;
  scopes?: string[];
}): Promise<StoredGoogleToken | null> {
  const email = sessionFallback?.email || process.env.ALLOWED_EMAIL?.trim() || memoryToken?.email;
  const sb = getSupabaseAdmin();
  if (sb && email) {
    try {
      const { data } = await sb
        .from("oauth_tokens")
        .select("email, encrypted_refresh_token, scopes")
        .eq("email", email)
        .maybeSingle();
      if (data?.encrypted_refresh_token) {
        const decrypted = decryptSecret(data.encrypted_refresh_token);
        if (decrypted) {
          return {
            email: data.email,
            refreshToken: decrypted,
            scopes: Array.isArray(data.scopes) ? data.scopes : [],
          };
        }
      }
    } catch {
      /* fallback below */
    }
  }

  if (sessionFallback?.encryptedRefreshToken) {
    const decrypted = decryptSecret(sessionFallback.encryptedRefreshToken);
    if (decrypted && email) {
      return {
        email,
        refreshToken: decrypted,
        scopes: sessionFallback.scopes ?? [],
      };
    }
  }

  return memoryToken;
}

export async function clearStoredGoogleToken(email?: string) {
  memoryToken = null;
  const sb = getSupabaseAdmin();
  if (!sb || !email) return;
  try {
    await sb.from("oauth_tokens").delete().eq("email", email);
  } catch {
    /* ignore */
  }
}

export async function getGoogleOAuthClient(sessionFallback?: {
  email?: string | null;
  encryptedRefreshToken?: string;
  scopes?: string[];
}) {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  const stored = await getStoredGoogleToken(sessionFallback);
  if (!stored?.refreshToken) return null;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000";
  const oauth2 = new google.auth.OAuth2(clientId, clientSecret, `${appUrl}/api/auth/callback/google`);
  oauth2.setCredentials({ refresh_token: stored.refreshToken });
  return { auth: oauth2, scopes: stored.scopes, email: stored.email };
}

export async function recordFailedSignIn(email: string | null | undefined, reason: string) {
  const entry = {
    email: email || "unknown",
    reason,
    at: new Date().toISOString(),
  };
  const sb = getSupabaseAdmin();
  if (!sb) return;
  try {
    const { data } = await sb.from("app_settings").select("value").eq("key", "failed_signins").maybeSingle();
    const list = Array.isArray(data?.value) ? data.value : [];
    const next = [entry, ...list].slice(0, 25);
    await sb.from("app_settings").upsert({
      key: "failed_signins",
      value: next,
      updated_at: new Date().toISOString(),
    });
  } catch {
    /* ignore */
  }
}
