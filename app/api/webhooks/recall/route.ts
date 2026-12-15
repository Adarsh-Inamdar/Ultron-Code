import { NextResponse } from "next/server";
import { z } from "zod";
import { triggerAutomationEvent } from "@/lib/integrations/automations";
import { generateStructuredJson } from "@/lib/integrations/gemini";
import { createApproval, listMemories, logAction } from "@/lib/integrations/memory";
import { saveNote } from "@/lib/integrations/notes";
import { fetchRecallTranscript, updateMeetingByBotId } from "@/lib/integrations/recall";
import { safeEqual, wrapUntrustedData } from "@/lib/security";

const MeetingDigestSchema = z.object({
  attendees: z.array(z.string()).default([]),
  summary_bullets: z.array(z.string()).max(6).default([]),
  decisions: z.array(z.string()).max(8).default([]),
  action_items: z.array(z.object({ item: z.string(), owner: z.string().optional(), due: z.string().optional() })).default([]),
  open_questions: z.array(z.string()).max(5).default([]),
  quotes: z.array(z.string()).max(3).default([]),
});

export async function POST(req: Request) {
  // Verify optional webhook secret if configured (or Recall signature token query/header)
  const expectedSecret = process.env.RECALL_WEBHOOK_SECRET?.trim() || process.env.CRON_SECRET?.trim();
  const headerToken = req.headers.get("x-recall-secret") || req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (process.env.RECALL_WEBHOOK_SECRET?.trim() && !safeEqual(headerToken, expectedSecret)) {
    return NextResponse.json({ error: "Invalid Recall webhook secret" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    event?: string;
    data?: { bot_id?: string; status?: { code?: string }; transcript?: string };
  };
  const botId = body.data?.bot_id;
  if (!botId) {
    return NextResponse.json({ error: "Missing bot_id" }, { status: 400 });
  }

  const code = body.data?.status?.code || body.event || "";
  if (code.includes("in_call")) {
    await updateMeetingByBotId(botId, { status: "in_call" });
    return NextResponse.json({ ok: true, status: "in_call" });
  }

  if (code.includes("done") || code.includes("call_ended") || body.event === "bot.done") {
    const transcript = body.data?.transcript || (await fetchRecallTranscript(botId)) || "";
    const memories = await listMemories();
    const myName = memories.find((m) => /^(name|naam|owner)$/i.test(m.key))?.value.split("(")[0].trim() || "Boss";

    let digest: z.infer<typeof MeetingDigestSchema> | null = null;
    if (transcript) {
      try {
        digest = await generateStructuredJson(
          `Summarise this meeting transcript in English (even if spoken in Hinglish). Return JSON with attendees, summary_bullets (max 5), decisions, action_items (each with item, owner, due if mentioned), open_questions, and quotes (max 3).\n\n${wrapUntrustedData("transcript", transcript.slice(0, 12000))}`,
          MeetingDigestSchema,
        );
      } catch {
        digest = null;
      }
    }

    const summaryText = digest?.summary_bullets.join(" ") || "Meeting completed and transcribed.";
    const decisions = digest?.decisions ?? [];
    const allItems = (digest?.action_items ?? []).map((a) =>
      `${a.item}${a.owner ? ` (${a.owner})` : ""}${a.due ? ` — due ${a.due}` : ""}`,
    );

    // Store transcript in meetings.transcript; NEVER in action_log
    const session = await updateMeetingByBotId(botId, {
      status: "done",
      transcript,
      summary: summaryText,
      decisions,
      actionItems: allItems,
    });

    // Power-up 1 upgrade: create a Meeting note automatically
    const mdBody = [
      `## Attendees\n${digest?.attendees.join(", ") || "See calendar event"}`,
      `## Summary\n${(digest?.summary_bullets ?? [summaryText]).map((b) => `- ${b}`).join("\n")}`,
      `## Decisions\n${decisions.map((d) => `- ${d}`).join("\n") || "- None recorded"}`,
      `## Action items\n${allItems.map((i) => `- ${i}`).join("\n") || "- None"}`,
      digest?.open_questions.length ? `## Open questions\n${digest.open_questions.map((q) => `- ${q}`).join("\n")}` : "",
      digest?.quotes.length ? `## Quotes worth keeping\n${digest.quotes.map((q) => `> "${q}"`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const note = await saveNote({
      title: `Meeting Notes — ${new Date().toISOString().slice(0, 10)}`,
      body: mdBody,
      kind: "meeting",
      tags: ["meetings"],
      source: "meeting",
      sourceRef: session?.id || botId,
      enrichNow: false,
    });

    // Offer "Add N tasks?" as one approval card for items assigned to owner
    const myItems = (digest?.action_items ?? [])
      .filter((a) => !a.owner || a.owner.toLowerCase().includes(myName.toLowerCase()) || /\b(me|i|boss|creator)\b/i.test(a.owner))
      .map((a) => a.item);

    if (myItems.length > 0) {
      await createApproval({
        tool: "add_meeting_tasks",
        title: `Add ${myItems.length} meeting task${myItems.length > 1 ? "s" : ""}?`,
        summary: myItems.join(" · "),
        payload: { items: myItems, meetingId: session?.id || botId, noteId: note.id },
      });
    }

    await logAction("meeting_done", { botId, noteId: note.id }, "Summary and meeting note created", true);
    void triggerAutomationEvent("meeting.done", { botId, noteId: note.id, summary: summaryText });
    return NextResponse.json({ ok: true, status: "done", noteId: note.id });
  }

  return NextResponse.json({ ok: true });
}
