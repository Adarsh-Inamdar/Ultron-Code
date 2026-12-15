import { connection, NextResponse } from "next/server";
import { auth } from "@/auth";
import { GMAIL_SCOPES, getStoredGoogleToken, isGoogleAuthConfigured, UPLOAD_SCOPE } from "@/lib/google-auth";

export async function GET() {
  await connection();
  const configured = isGoogleAuthConfigured();
  if (!configured) {
    return NextResponse.json({
      configured: false,
      signedIn: false,
      demo: true,
      user: null,
      scopes: [],
      hasUploadScope: false,
      hasGmailScope: false,
    });
  }

  const session = await auth();
  const allowed = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
  const email = session?.user?.email?.trim().toLowerCase();
  const signedIn = Boolean(session?.user && email && allowed && email === allowed);

  const stored = signedIn
    ? await getStoredGoogleToken({
        email: session?.user?.email,
        encryptedRefreshToken: session?.encryptedRefreshToken,
        scopes: session?.scopes,
      })
    : null;
  const scopes = stored?.scopes ?? session?.scopes ?? [];

  return NextResponse.json({
    configured: true,
    signedIn,
    demo: false,
    user: signedIn ? { name: session?.user?.name, email: session?.user?.email, image: session?.user?.image } : null,
    scopes,
    hasUploadScope: scopes.includes(UPLOAD_SCOPE),
    hasGmailScope: GMAIL_SCOPES.every((s) => scopes.includes(s)),
  });
}
