import { NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/auth-guard";
import { runDueScheduledAutomations } from "@/lib/integrations/automations";
import { isUltronPaused } from "@/lib/integrations/memory";

export async function GET(req: Request) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  if (await isUltronPaused()) {
    return NextResponse.json({ ok: true, paused: true, ran: 0 });
  }

  const res = await runDueScheduledAutomations();
  return NextResponse.json({ ok: true, ...res });
}
