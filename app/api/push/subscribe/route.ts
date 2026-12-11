import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { getVapidPublicKey, isPushConfigured, savePushSubscription, sendPushNotification } from "@/lib/integrations/push";

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  return NextResponse.json({
    configured: isPushConfigured(),
    publicKey: getVapidPublicKey(),
  });
}

const SubSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = SubSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid push subscription" }, { status: 400 });

  await savePushSubscription(parsed.data);
  return NextResponse.json({ ok: true });
}

export async function PUT() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const res = await sendPushNotification({
    title: "ULTRON",
    body: "Test phone notification — Web Push is live!",
    url: "/tasks",
  });
  return NextResponse.json(res);
}
