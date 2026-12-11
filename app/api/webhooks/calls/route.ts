import { NextResponse } from "next/server";
import { triggerAutomationEvent } from "@/lib/integrations/automations";
import { saveIncomingCall, setLiveCallState } from "@/lib/integrations/calls";
import { addTask, logAction } from "@/lib/integrations/memory";
import { sendPushNotification } from "@/lib/integrations/push";
import { maybeSendTelegramAlert } from "@/lib/integrations/telegram";
import { safeEqual } from "@/lib/security";
import type { CallIntent } from "@/lib/types";

function classifyIntent(raw: string): CallIntent {
  const s = raw.toLowerCase();
  if (/brand|sponsor|collab|deal|campaign|budget|reel/.test(s)) return "Brand deal";
  if (/spam|loan|credit card|robocall|telemarket/.test(s)) return "Spam";
  if (/personal|family|mom|dad|friend/.test(s)) return "Personal";
  return "Other";
}

export async function POST(req: Request) {
  const expected = process.env.CALLS_WEBHOOK_SECRET?.trim();
  const provided =
    req.headers.get("x-vapi-secret") ||
    req.headers.get("x-webhook-secret") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

  if (!expected || !safeEqual(provided, expected)) {
    return NextResponse.json({ error: "Invalid webhook secret" }, { status: 401 });
  }

  const payload = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const msg = (payload.message as Record<string, unknown> | undefined) ?? payload;
  const type = String(msg.type || payload.event || "end-of-call-report");

  // Live call status updates
  if (type === "status-update" && String(msg.status) === "in-progress") {
    const call = (msg.call as Record<string, unknown> | undefined) ?? {};
    const customer = (call.customer as Record<string, unknown> | undefined) ?? {};
    setLiveCallState({
      id: String(call.id || "live"),
      caller: String(customer.name || "Caller"),
      number: String(customer.number || "Unknown"),
      startedAt: new Date().toISOString(),
      transcriptTail: String(msg.transcript || "Ultron AI receptionist is answering…"),
    });
    return NextResponse.json({ ok: true });
  }

  setLiveCallState(null);

  const callObj = (msg.call as Record<string, unknown> | undefined) ?? payload;
  const customer = (callObj.customer as Record<string, unknown> | undefined) ?? {};
  const analysis = (msg.analysis as Record<string, unknown> | undefined) ?? {};
  const caller = String(payload.caller || customer.name || analysis.callerName || "Unknown caller");
  const company = String(payload.company || analysis.company || "");
  const number = String(payload.number || customer.number || "Private");
  const summary = String(payload.summary || analysis.summary || msg.summary || "Call handled by Ultron AI receptionist.");
  const intentRaw = String(payload.intent || analysis.intent || summary);
  const intent = classifyIntent(intentRaw);
  const durationSec = Number(payload.durationSec || msg.durationSeconds || 0);
  const callbackTime = typeof payload.callbackTime === "string" ? payload.callbackTime : undefined;

  const saved = await saveIncomingCall({
    caller: company ? `${caller} (${company})` : caller,
    number,
    startedAt: new Date().toISOString(),
    durationSec,
    summary,
    intent,
    missed: durationSec === 0,
    raw: payload,
  });

  // Power-up 2: Connect calls to tasks (Brand deal -> P1, Personal -> P2, Spam -> no task)
  if (intent === "Brand deal" || intent === "Personal") {
    const priority = intent === "Brand deal" ? 1 : 2;
    const taskTitle = `Call back ${caller}${company ? ` (${company})` : ""}`;
    await addTask({
      title: taskTitle,
      priority,
      dueAt: callbackTime,
      remindAt: callbackTime,
      source: `call:${saved.id}`,
    });
    await sendPushNotification({
      title: intent === "Brand deal" ? `💼 Brand deal call: ${caller}` : `📞 Personal call: ${caller}`,
      body: summary.slice(0, 120),
      url: "/calls",
    });
    await maybeSendTelegramAlert(`📞 ${intent} call from ${saved.caller}:\n${summary}`);
  }

  await logAction("call_webhook", { caller: saved.caller, intent }, "Call logged", true);
  void triggerAutomationEvent("call.received", { callId: saved.id, caller: saved.caller, intent, summary });

  return NextResponse.json({ ok: true, callId: saved.id, intent });
}
