import { NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/auth-guard";
import { generateMorningBriefing } from "@/lib/integrations/briefings";
import { getServerSetting, isUltronPaused } from "@/lib/integrations/memory";

export async function GET(req: Request) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  if (await isUltronPaused()) return NextResponse.json({ ok: true, paused: true });
  if (!(await getServerSetting("briefingMorning", true))) {
    return NextResponse.json({ ok: true, disabled: true });
  }

  const res = await generateMorningBriefing({ saveAsNote: true, sendNotification: true });
  return NextResponse.json({ ok: true, skipped: res.skipped, noteId: res.note?.id });
}
