import { NextResponse } from "next/server";
import { signIn } from "@/auth";
import { BASE_GOOGLE_SCOPES, GMAIL_SCOPES, isGoogleAuthConfigured, UPLOAD_SCOPE } from "@/lib/google-auth";

export async function GET(req: Request) {
  if (!isGoogleAuthConfigured()) {
    return NextResponse.redirect(new URL("/settings?auth=not_configured", req.url));
  }

  const url = new URL(req.url);
  const add = url.searchParams.get("add") ?? "";
  const redirectTo = url.searchParams.get("redirectTo") || "/settings";

  const scopes = [...BASE_GOOGLE_SCOPES];
  if (add.includes("uploads")) scopes.push(UPLOAD_SCOPE);
  if (add.includes("gmail")) scopes.push(...GMAIL_SCOPES);

  await signIn("google", { redirectTo }, {
    scope: Array.from(new Set(scopes)).join(" "),
    include_granted_scopes: "true",
    access_type: "offline",
    prompt: "consent",
  });

  return NextResponse.redirect(new URL(redirectTo, req.url));
}
