import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import {
  addTask,
  createApproval,
  getApproval,
  isUltronPaused,
  listApprovals,
  logAction,
  updateApproval,
} from "@/lib/integrations/memory";
import { runRegisteredTool } from "@/lib/tools/registry";

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const approvals = await listApprovals();
  return NextResponse.json({ approvals });
}

const DecideSchema = z.object({
  action: z.enum(["create", "approve", "cancel", "edit"]),
  id: z.string().optional(),
  tool: z.string().optional(),
  title: z.string().optional(),
  summary: z.string().optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = DecideSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid approvals request" }, { status: 400 });
  const data = parsed.data;

  if (data.action === "create") {
    if (!data.tool) return NextResponse.json({ error: "Missing tool" }, { status: 400 });
    const item = await createApproval({
      tool: data.tool,
      title: data.title || data.tool,
      summary: data.summary || JSON.stringify(data.payload ?? {}),
      payload: data.payload ?? {},
    });
    return NextResponse.json({ approval: item });
  }

  if (!data.id) return NextResponse.json({ error: "Missing approval id" }, { status: 400 });
  const target = await getApproval(data.id);
  if (!target) return NextResponse.json({ error: "Approval not found" }, { status: 404 });

  if (data.action === "edit") {
    const updated = await updateApproval(target.id, {
      payload: data.payload ?? target.payload,
      summary: data.summary ?? target.summary,
    });
    return NextResponse.json({ approval: updated });
  }

  if (data.action === "cancel") {
    const updated = await updateApproval(target.id, {
      status: "cancelled",
      decidedAt: new Date().toISOString(),
    });
    await logAction(target.tool, target.payload, "Cancelled by user", false);
    return NextResponse.json({ approval: updated });
  }

  // Approve and execute the tool!
  if (await isUltronPaused()) {
    return NextResponse.json({ error: "Ultron is paused — turn off Pause in Settings first." }, { status: 409 });
  }

  let execResult: unknown = null;
  if (target.tool === "add_meeting_tasks") {
    const items = Array.isArray(target.payload.items) ? target.payload.items.map(String) : [];
    const meetingId = String(target.payload.meetingId || "meeting");
    const created = [];
    for (const title of items) {
      created.push(await addTask({ title, source: `meeting:${meetingId}` }));
    }
    execResult = { createdCount: created.length };
    await logAction("add_meeting_tasks", { count: created.length }, `Created ${created.length} tasks`, true);
  } else {
    const exec = await runRegisteredTool(target.tool, target.payload, {
      email: auth.email,
      encryptedRefreshToken: auth.encryptedRefreshToken,
      scopes: auth.scopes,
      allowApprovalBypass: true,
    });
    if (!exec.ok) {
      return NextResponse.json({ error: exec.error || "Execution failed" }, { status: 400 });
    }
    execResult = exec.result;
  }

  const updated = await updateApproval(target.id, {
    status: "approved",
    decidedAt: new Date().toISOString(),
  });
  return NextResponse.json({ approval: updated, result: execResult });
}
