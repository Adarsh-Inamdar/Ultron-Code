import { NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/auth-guard";
import { isUltronPaused } from "@/lib/integrations/memory";
import { processDueReminders } from "@/lib/integrations/push";

export async function GET(req: Request) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  if (await isUltronPaused()) {
    return NextResponse.json({ ok: true, paused: true, notified: 0 });
  }
  const res = await processDueReminders();
  return NextResponse.json({ ok: true, ...res });
}
