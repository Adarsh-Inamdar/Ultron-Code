import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { draftReply, getThread, inboxSummary, mailToNote, mailToTask, searchMail } from "@/lib/integrations/gmail";
import { logAction } from "@/lib/integrations/memory";

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const threadId = url.searchParams.get("threadId");
  const q = url.searchParams.get("q");

  if (threadId) {
    const thread = await getThread(threadId, auth);
    if (!thread) return NextResponse.json({ error: "Thread not found" }, { status: 404 });
    return NextResponse.json({ thread });
  }
  if (q) {
    const res = await searchMail(q, auth);
    return NextResponse.json(res);
  }
  const summary = await inboxSummary({}, auth);
  return NextResponse.json(summary);
}

const PostSchema = z.object({
  action: z.enum(["draft_reply", "to_task", "to_note"]),
  threadId: z.string().min(1),
  instructions: z.string().optional(),
  tone: z.enum(["friendly", "formal", "short", "negotiate"]).optional(),
  due: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = PostSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid Gmail request" }, { status: 400 });
  const d = parsed.data;

  if (d.action === "draft_reply") {
    const res = await draftReply(
      { threadId: d.threadId, instructions: d.instructions || "Write a polite reply.", tone: d.tone },
      auth,
    );
    await logAction("draft_reply", { threadId: d.threadId, subject: res.subject, to: res.to }, "Draft saved to Gmail Drafts");
    return NextResponse.json(res);
  }

  if (d.action === "to_task") {
    const task = await mailToTask(d.threadId, d.due, auth);
    return NextResponse.json({ task });
  }

  const note = await mailToNote(d.threadId, auth);
  return NextResponse.json({ note });
}
