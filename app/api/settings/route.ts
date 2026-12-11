import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { getServerSetting, listActionLogs, setServerSetting } from "@/lib/integrations/memory";

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const [
    paused,
    briefingMorning,
    briefingEvening,
    briefingWeekly,
    telegramVoiceReplies,
    telegramOutput,
    keyRotationDate,
    lastBackupDate,
    failedSignins,
    actionLog,
  ] = await Promise.all([
    getServerSetting("paused", false),
    getServerSetting("briefingMorning", true),
    getServerSetting("briefingEvening", true),
    getServerSetting("briefingWeekly", true),
    getServerSetting("telegramVoiceReplies", true),
    getServerSetting("telegramOutput", true),
    getServerSetting<string | null>("keyRotationDate", null),
    getServerSetting<string | null>("lastBackupDate", null),
    getServerSetting<unknown[]>("failed_signins", []),
    listActionLogs(100),
  ]);

  return NextResponse.json({
    settings: {
      paused,
      briefingMorning,
      briefingEvening,
      briefingWeekly,
      telegramVoiceReplies,
      telegramOutput,
    },
    security: {
      keyRotationDate,
      lastBackupDate,
      failedSignins,
    },
    actionLog,
  });
}

const PatchSchema = z.object({
  paused: z.boolean().optional(),
  briefingMorning: z.boolean().optional(),
  briefingEvening: z.boolean().optional(),
  briefingWeekly: z.boolean().optional(),
  telegramVoiceReplies: z.boolean().optional(),
  telegramOutput: z.boolean().optional(),
  keyRotationDate: z.string().nullable().optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = PatchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid settings update" }, { status: 400 });

  for (const [k, v] of Object.entries(parsed.data)) {
    if (v !== undefined) {
      await setServerSetting(k, v);
    }
  }
  return NextResponse.json({ ok: true });
}
