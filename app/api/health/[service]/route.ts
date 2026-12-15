import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth-guard";
import { getGoogleOAuthClient } from "@/lib/google-auth";
import { getActiveGeminiModel, mapGeminiError, withGeminiModelRetry } from "@/lib/integrations/gemini";
import { getGeminiModel, hasEnv, SERVICES, serviceMode, type ServiceId } from "@/lib/integrations/status";
import { getSupabaseAdmin } from "@/lib/supabase";

// Real connection pings per service. Never returns key values — only status & missing key names.
export async function GET(_req: Request, { params }: { params: Promise<{ service: string }> }) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { service } = await params;
  if (!(service in SERVICES)) {
    return NextResponse.json({ error: "Unknown service" }, { status: 404 });
  }
  const id = service as ServiceId;
  const s = SERVICES[id];
  const missing = s.env.filter((k) => !hasEnv(k));
  const mode = serviceMode(id);

  if (mode === "demo") {
    return NextResponse.json({
      service: id,
      mode: "demo",
      keysPresent: missing.length === 0,
      missing,
      message: missing.length ? `Demo mode — add ${missing.join(", ")} to .env.local.` : "Running in Demo mode.",
    });
  }

  try {
    if (id === "gemini") {
      const configured = getGeminiModel();
      await withGeminiModelRetry((model, ai) => ai.models.generateContent({ model, contents: "Reply with OK" }));
      const active = getActiveGeminiModel();
      const note =
        active !== configured
          ? `Connected (${active} · auto-resolved from retired '${configured}' — update GEMINI_MODEL=${active} in .env).`
          : `Connected (${active}).`;
      return NextResponse.json({ service: id, mode: "live", keysPresent: true, missing: [], message: note });
    }

    if (id === "elevenlabs") {
      const key = process.env.ELEVENLABS_API_KEY!.trim();
      const voiceId = process.env.ELEVENLABS_VOICE_ID!.trim();
      const res = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}`, {
        headers: { "xi-api-key": key },
      });
      if (res.ok) {
        return NextResponse.json({ service: id, mode: "live", keysPresent: true, missing: [], message: "Connected · voice verified." });
      }
      // Scoped TTS-only keys may lack voices_read permission; test a tiny TTS synthesis directly.
      const { synthesizeSpeechStream } = await import("@/lib/integrations/elevenlabs");
      const tts = await synthesizeSpeechStream("OK");
      if ("stream" in tts) {
        await tts.stream.cancel().catch(() => {});
        return NextResponse.json({ service: id, mode: "live", keysPresent: true, missing: [], message: "Connected · TTS stream verified." });
      }
      return NextResponse.json({
        service: id,
        mode: "error",
        keysPresent: true,
        missing: [],
        message: tts.error,
      });
    }

    if (id === "google") {
      const oauth = await getGoogleOAuthClient(auth);
      if (!oauth) {
        return NextResponse.json({
          service: id,
          mode: "demo",
          keysPresent: true,
          missing: [],
          message: "Keys found — click 'Sign in with Google' to connect your channel & calendar.",
        });
      }
      return NextResponse.json({
        service: id,
        mode: "live",
        keysPresent: true,
        missing: [],
        message: `Signed in as ${oauth.email} (${oauth.scopes.length} scopes).`,
      });
    }

    if (id === "supabase") {
      const sb = getSupabaseAdmin();
      if (!sb) throw new Error("Supabase not initialized");
      const { error } = await sb.from("memories").select("id").limit(1);
      if (error) {
        const hint =
          error.code === "42501"
            ? "Permission denied (42501). Ensure SUPABASE_SERVICE_ROLE_KEY is your 'service_role' / 'secret' key (not anon/publishable) and re-run supabase/schema.sql in SQL Editor."
            : `Connected, but schema check failed: ${error.message}. Run supabase/schema.sql in SQL Editor.`;
        return NextResponse.json({
          service: id,
          mode: "error",
          keysPresent: true,
          missing: [],
          message: hint,
        });
      }
      return NextResponse.json({ service: id, mode: "live", keysPresent: true, missing: [], message: "Connected · tables verified." });
    }

    if (id === "recall") {
      const region = process.env.RECALL_REGION?.trim() || "us-west-2";
      const res = await fetch(`https://${region}.recall.ai/api/v1/bot/?limit=1`, {
        headers: { Authorization: `Token ${process.env.RECALL_API_KEY!.trim()}` },
      });
      if (!res.ok) {
        return NextResponse.json({ service: id, mode: "error", keysPresent: true, missing: [], message: `Recall.ai error (${res.status})` });
      }
      return NextResponse.json({ service: id, mode: "live", keysPresent: true, missing: [], message: `Connected (${region}).` });
    }

    if (id === "telegram") {
      const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN!.trim()}/getMe`);
      if (!res.ok) {
        return NextResponse.json({ service: id, mode: "error", keysPresent: true, missing: [], message: `Telegram error (${res.status})` });
      }
      const j = (await res.json()) as { result?: { username?: string } };
      return NextResponse.json({ service: id, mode: "live", keysPresent: true, missing: [], message: `Connected (@${j.result?.username || "bot"}).` });
    }

    return NextResponse.json({ service: id, mode: "live", keysPresent: true, missing: [], message: "Keys verified." });
  } catch (err) {
    const msg = id === "gemini" ? mapGeminiError(err).message : err instanceof Error ? err.message : String(err);
    return NextResponse.json({ service: id, mode: "error", keysPresent: true, missing: [], message: msg });
  }
}
