import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { generateStructuredJson } from "@/lib/integrations/gemini";
import { addTask, deleteTask, listTasks, logAction, updateTask } from "@/lib/integrations/memory";
import { completeTaskWithRepeat } from "@/lib/integrations/push";
import { runRegisteredTool } from "@/lib/tools/registry";

const ParsedTaskSchema = z.object({
  title: z.string().min(1),
  dueAt: z.string().nullable().optional(),
  remindAt: z.string().nullable().optional(),
  priority: z.number().int().min(1).max(3).default(2),
  repeatRule: z.string().nullable().optional(),
  project: z.string().nullable().optional(),
});

function heuristicParseTask(text: string): z.infer<typeof ParsedTaskSchema> {
  const lower = text.toLowerCase();
  const priority = /high priority|urgent|p1|asap/.test(lower) ? 1 : /low priority|p3/.test(lower) ? 3 : 2;
  let repeatRule: string | null = null;
  if (/\bevery day\b|\bdaily\b/.test(lower)) repeatRule = "DAILY";
  else if (/\bweekdays\b/.test(lower)) repeatRule = "WEEKDAYS";
  else if (/\bevery tuesday\b/.test(lower)) repeatRule = "WEEKLY;BYDAY=TU";
  else if (/\bevery monday\b/.test(lower)) repeatRule = "WEEKLY;BYDAY=MO";
  else if (/\bevery week\b|\bweekly\b/.test(lower)) repeatRule = "WEEKLY";
  else if (/\bmonthly\b/.test(lower)) repeatRule = "MONTHLY;BYMONTHDAY=1";

  const clean = text
    .replace(/\b(remind me to|high priority|medium priority|low priority)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return { title: clean || text, priority, repeatRule };
}

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const tasks = await listTasks();
  return NextResponse.json({ tasks });
}

const PostSchema = z.object({
  action: z.enum(["create", "parse", "block_time"]).default("create"),
  naturalText: z.string().optional(),
  title: z.string().optional(),
  notes: z.string().optional(),
  dueAt: z.string().optional(),
  remindAt: z.string().optional(),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  repeatRule: z.string().optional(),
  project: z.string().optional(),
  source: z.string().optional(),
  taskId: z.string().optional(),
  start: z.string().optional(),
  minutes: z.number().int().min(15).max(480).optional(),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = PostSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid task payload" }, { status: 400 });
  const d = parsed.data;

  if (d.action === "parse") {
    if (!d.naturalText?.trim()) return NextResponse.json({ error: "Missing naturalText" }, { status: 400 });
    const nowIst = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    let result: z.infer<typeof ParsedTaskSchema> | null = null;
    try {
      result = await generateStructuredJson(
        `Parse this natural-language task (current IST time: ${nowIst}) into JSON: { title, dueAt (ISO +05:30 or null), remindAt (ISO +05:30 or null), priority (1=high,2=medium,3=low), repeatRule (DAILY | WEEKDAYS | WEEKLY;BYDAY=TU | MONTHLY;BYMONTHDAY=1 | null), project (string or null) }.\nInput: "${d.naturalText}"`,
        ParsedTaskSchema,
      );
    } catch {
      result = null;
    }
    return NextResponse.json({ parsed: result ?? heuristicParseTask(d.naturalText) });
  }

  if (d.action === "block_time") {
    if (!d.start) return NextResponse.json({ error: "Missing start datetime" }, { status: 400 });
    const res = await runRegisteredTool(
      "block_time",
      { task_id: d.taskId, title: d.title, start: d.start, minutes: d.minutes ?? 60 },
      auth,
    );
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  }

  if (!d.title?.trim()) return NextResponse.json({ error: "Title is required" }, { status: 400 });
  const task = await addTask({
    title: d.title.trim(),
    notes: d.notes,
    dueAt: d.dueAt,
    remindAt: d.remindAt ?? d.dueAt,
    priority: (d.priority as 1 | 2 | 3) ?? 2,
    repeatRule: d.repeatRule,
    project: d.project,
    source: d.source ?? "manual",
  });
  await logAction("add_task", { title: task.title, priority: task.priority }, "Task created");
  return NextResponse.json({ task });
}

const PatchSchema = z.object({
  id: z.string().min(1),
  toggleDone: z.boolean().optional(),
  done: z.boolean().optional(),
  title: z.string().optional(),
  priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  dueAt: z.string().optional(),
  remindAt: z.string().optional(),
  project: z.string().optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = PatchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid task update" }, { status: 400 });
  const { id, toggleDone, done, ...rest } = parsed.data;

  if (toggleDone || done === true) {
    const res = await completeTaskWithRepeat(id);
    if (!res) return NextResponse.json({ error: "Task not found" }, { status: 404 });
    return NextResponse.json({ task: res.updated, nextTask: res.nextTask });
  }

  const updated = await updateTask(id, { ...(done !== undefined ? { done } : {}), ...rest });
  if (!updated) return NextResponse.json({ error: "Task not found" }, { status: 404 });
  return NextResponse.json({ task: updated });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  const ok = await deleteTask(id);
  return NextResponse.json({ ok });
}
