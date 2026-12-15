import { NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/auth-guard";
import { getServerSetting, isUltronPaused, logAction } from "@/lib/integrations/memory";
import { sendPushNotification } from "@/lib/integrations/push";
import { maybeSendTelegramAlert } from "@/lib/integrations/telegram";

export async function GET(req: Request) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  if (await isUltronPaused()) return NextResponse.json({ ok: true, paused: true });
  if (!(await getServerSetting("briefingEvening", true))) {
    return NextResponse.json({ ok: true, disabled: true });
  }

  const push = await sendPushNotification({
    title: "🌙 Ready for your 2-minute recap?",
    body: "Tap to answer 3 quick voice journal questions and set tomorrow's top priority.",
    url: "/tasks?recap=1",
  });
  await maybeSendTelegramAlert("🌙 Ready for your 2-minute evening recap? Reply with your win today, what drained you, and tomorrow's top priority.");
  await logAction("cron_recap", {}, `Nudge sent (${push.sent})`);
  return NextResponse.json({ ok: true, push });
}
