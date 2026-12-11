import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { BASE_GOOGLE_SCOPES, isGoogleAuthConfigured, recordFailedSignIn, saveGoogleRefreshToken } from "@/lib/google-auth";
import { encryptSecret } from "@/lib/security";

declare module "next-auth" {
  interface Session {
    user: {
      name?: string | null;
      email?: string | null;
      image?: string | null;
    };
    scopes?: string[];
    encryptedRefreshToken?: string;
  }
}

function getSecret() {
  return process.env.AUTH_SECRET?.trim() || "ultron-demo-mode-ephemeral-secret-not-for-prod";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  secret: getSecret(),
  trustHost: true,
  providers: [
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID?.trim() || "demo-client-id",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() || "demo-client-secret",
      authorization: {
        params: {
          access_type: "offline",
          prompt: "consent",
          include_granted_scopes: "true",
          scope: BASE_GOOGLE_SCOPES.join(" "),
        },
      },
    }),
  ],
  session: { strategy: "jwt" },
  callbacks: {
    async signIn({ user }) {
      if (!isGoogleAuthConfigured()) return false;
      const allowed = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
      const email = user.email?.trim().toLowerCase();
      if (!allowed || !email || email !== allowed) {
        await recordFailedSignIn(user.email, "Email not in ALLOWED_EMAIL");
        return false;
      }
      return true;
    },
    async jwt({ token, account, user }) {
      if (account && user?.email) {
        const scopes = (account.scope ?? "").split(/\s+/).filter(Boolean);
        token.scopes = Array.from(new Set([...(Array.isArray(token.scopes) ? (token.scopes as string[]) : []), ...scopes]));
        if (account.refresh_token) {
          token.encryptedRefreshToken = encryptSecret(account.refresh_token);
          await saveGoogleRefreshToken(user.email, account.refresh_token, token.scopes as string[]);
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.email) {
        session.user.email = token.email;
      }
      session.scopes = Array.isArray(token.scopes) ? (token.scopes as string[]) : [];
      if (typeof token.encryptedRefreshToken === "string") {
        session.encryptedRefreshToken = token.encryptedRefreshToken;
      }
      return session;
    },
  },
});
