import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { getCalendar } from "@/lib/integrations/calendar";
import { runRegisteredTool } from "@/lib/tools/registry";

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const days = Math.min(30, Math.max(1, Number(url.searchParams.get("days") ?? 14)));
  const now = new Date();
  const cal = await getCalendar(auth);
  const events = await cal.listEvents({
    from: new Date(now.getTime() - 12 * 3600000),
    to: new Date(now.getTime() + days * 86400000),
  });
  return NextResponse.json({ mode: cal.mode, events });
}

const CreateSchema = z.object({
  title: z.string().trim().min(1),
  start: z.string().min(1),
  durationMin: z.number().int().min(5).max(480).default(30),
  guests: z.array(z.string()).default([]),
  addMeet: z.boolean().default(true),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = CreateSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid event payload" }, { status: 400 });
  }

  const res = await runRegisteredTool("create_event", parsed.data, auth);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json(res);
}
