import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth-guard";
import { transcribeAudio } from "@/lib/integrations/elevenlabs";

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const form = await req.formData().catch(() => null);
  const file = form?.get("audio");
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: "Missing audio file in form field 'audio'" }, { status: 400 });
  }

  const res = await transcribeAudio(file, file instanceof File ? file.name : "voice.webm");
  if ("error" in res) {
    return NextResponse.json({ error: res.error }, { status: res.status });
  }
  return NextResponse.json({ text: res.text });
}
