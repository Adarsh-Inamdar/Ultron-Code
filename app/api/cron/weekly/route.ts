import { NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/auth-guard";
import { generateWeeklyReview } from "@/lib/integrations/briefings";
import { getServerSetting, isUltronPaused } from "@/lib/integrations/memory";

export async function GET(req: Request) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  if (await isUltronPaused()) return NextResponse.json({ ok: true, paused: true });
  if (!(await getServerSetting("briefingWeekly", true))) {
    return NextResponse.json({ ok: true, disabled: true });
  }

  const res = await generateWeeklyReview();
  return NextResponse.json({ ok: true, skipped: res.skipped, noteId: res.note.id });
}
