import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { synthesizeSpeechStream } from "@/lib/integrations/elevenlabs";
import { checkRateLimit } from "@/lib/security";

const BodySchema = z.object({
  text: z.string().trim().min(1).max(2500),
  speed: z.number().min(0.7).max(1.2).optional(),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const rl = checkRateLimit(`tts:${auth.email}`, 30, 60_000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: `TTS rate limit reached (30/min). Retry in ${rl.retryAfterSec}s.` },
      { status: 429 },
    );
  }

  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Invalid TTS body" }, { status: 400 });
  }

  const res = await synthesizeSpeechStream(body.text, { speed: body.speed });
  if ("error" in res) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }

  return new Response(res.stream, {
    headers: {
      "Content-Type": res.contentType,
      "Cache-Control": "no-store",
    },
  });
}
