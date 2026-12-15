import "server-only";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { isGoogleAuthConfigured } from "@/lib/google-auth";
import { safeEqual } from "@/lib/security";

export interface AuthCheckOk {
  ok: true;
  demo: boolean;
  email: string;
  name?: string | null;
  image?: string | null;
  scopes: string[];
  encryptedRefreshToken?: string;
}

export interface AuthCheckFail {
  ok: false;
  response: NextResponse;
}

/**
 * Verifies the user session on API routes.
 * - When Google OAuth + ALLOWED_EMAIL are configured: strictly requires an authenticated session matching ALLOWED_EMAIL.
 * - When not configured (zero-key DEMO mode): allows demo mode so the app runs out of the box.
 */
export async function requireApiAuth(): Promise<AuthCheckOk | AuthCheckFail> {
  if (!isGoogleAuthConfigured()) {
    return { ok: true, demo: true, email: "demo@ultron.local", name: "Boss", scopes: [] };
  }

  try {
    const session = await auth();
    const allowed = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
    const email = session?.user?.email?.trim().toLowerCase();
    if (!session?.user || !email || !allowed || email !== allowed) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Unauthorized — sign in with your allowed Google account." }, { status: 401 }),
      };
    }
    return {
      ok: true,
      demo: false,
      email,
      name: session.user.name,
      image: session.user.image,
      scopes: session.scopes ?? [],
      encryptedRefreshToken: session.encryptedRefreshToken,
    };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
}

/** Checks Authorization: Bearer <CRON_SECRET> on cron routes. */
export function requireCronAuth(req: Request): NextResponse | null {
  const secret = process.env.CRON_SECRET?.trim();
  const header = req.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : null;
  if (!secret || !safeEqual(token, secret)) {
    return NextResponse.json({ error: "Unauthorized cron request" }, { status: 401 });
  }
  return null;
}
