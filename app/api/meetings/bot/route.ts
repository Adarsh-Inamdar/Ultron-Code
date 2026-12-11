import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { createMeetingBot, getMeetingBotStatus, listMeetingSessions } from "@/lib/integrations/recall";
import { logAction } from "@/lib/integrations/memory";

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const botId = new URL(req.url).searchParams.get("botId");
  if (botId) {
    const session = await getMeetingBotStatus(botId);
    return NextResponse.json({ session });
  }
  const sessions = await listMeetingSessions();
  return NextResponse.json({ sessions });
}

const CreateSchema = z.object({
  eventId: z.string().default("manual"),
  meetUrl: z.string().url(),
  title: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = CreateSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid meeting bot payload" }, { status: 400 });
  }

  try {
    const res = await createMeetingBot(parsed.data);
    await logAction("send_notetaker", { meetUrl: parsed.data.meetUrl }, `Bot ${res.session.botId} (${res.mode})`, true);
    return NextResponse.json(res);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logAction("send_notetaker", { meetUrl: parsed.data.meetUrl }, msg, false);
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
