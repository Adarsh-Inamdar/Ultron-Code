import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import {
  askNotes,
  getNote,
  listNotes,
  noteToTasks,
  restoreNote,
  saveNote,
  searchNotes,
  semanticSearchNotes,
  softDeleteNote,
  summariseNotes,
  updateNote,
} from "@/lib/integrations/notes";
import { logAction } from "@/lib/integrations/memory";
import { runRegisteredTool } from "@/lib/tools/registry";
import type { NoteKind, NoteSource } from "@/lib/types";

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (id) {
    const note = await getNote(id);
    if (!note) return NextResponse.json({ error: "Note not found" }, { status: 404 });
    return NextResponse.json({ note });
  }

  const query = url.searchParams.get("q")?.trim();
  const mode = url.searchParams.get("mode") || "keyword";
  const kind = url.searchParams.get("kind") || undefined;
  const tag = url.searchParams.get("tag") || undefined;
  const pinned = url.searchParams.get("pinned") === "true";
  const trash = url.searchParams.get("trash") === "true";

  if (query && mode === "semantic") {
    const notes = await semanticSearchNotes(query, 10);
    return NextResponse.json({ notes, searchMode: "semantic" });
  }
  if (query) {
    const notes = await searchNotes({ query, kind, tag, limit: 20 });
    return NextResponse.json({ notes, searchMode: "keyword" });
  }

  const notes = await listNotes({ kind, tag, pinned, trash, limit: 100 });
  return NextResponse.json({ notes, searchMode: "list" });
}

const PostSchema = z.object({
  action: z.enum(["create", "make_tasks", "summarise", "ask"]).default("create"),
  id: z.string().optional(),
  body: z.string().optional(),
  title: z.string().optional(),
  tags: z.array(z.string()).optional(),
  kind: z.enum(["idea", "meeting", "journal", "script", "lecture", "general"]).optional(),
  source: z.enum(["manual", "voice", "meeting", "telegram", "document"]).optional(),
  pinned: z.boolean().optional(),
  question: z.string().optional(),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = PostSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid notes payload" }, { status: 400 });
  const d = parsed.data;

  if (d.action === "ask") {
    if (!d.question?.trim()) return NextResponse.json({ error: "Missing question" }, { status: 400 });
    const res = await askNotes(d.question.trim());
    return NextResponse.json(res);
  }

  if (d.action === "make_tasks") {
    if (!d.id) return NextResponse.json({ error: "Missing note id" }, { status: 400 });
    const res = await noteToTasks(d.id);
    await logAction("note_to_tasks", { noteId: d.id }, `Created ${res.created.length} tasks`);
    return NextResponse.json(res);
  }

  if (d.action === "summarise") {
    if (d.id) {
      const note = await getNote(d.id);
      if (!note) return NextResponse.json({ error: "Note not found" }, { status: 404 });
      const summary = await summariseNotes({ kind: note.kind });
      return NextResponse.json({ summary: note.summary || summary });
    }
    const summary = await summariseNotes({ kind: d.kind });
    return NextResponse.json({ summary });
  }

  if (!d.body?.trim()) return NextResponse.json({ error: "Note body is required" }, { status: 400 });
  const note = await saveNote({
    body: d.body,
    title: d.title,
    tags: d.tags,
    kind: d.kind as NoteKind | undefined,
    source: (d.source as NoteSource) || "manual",
    pinned: d.pinned,
    enrichNow: false,
  });
  await logAction("save_note", { id: note.id, source: note.source }, `Saved "${note.title}"`);
  return NextResponse.json({ note });
}

const PatchSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  body: z.string().optional(),
  tags: z.array(z.string()).optional(),
  kind: z.enum(["idea", "meeting", "journal", "script", "lecture", "general"]).optional(),
  pinned: z.boolean().optional(),
  restore: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = PatchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid note update" }, { status: 400 });

  const { id, restore, ...patch } = parsed.data;
  const note = restore ? await restoreNote(id) : await updateNote(id, patch);
  if (!note) return NextResponse.json({ error: "Note not found" }, { status: 404 });
  return NextResponse.json({ note });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  const approveNow = url.searchParams.get("approve") === "true";
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  if (approveNow) {
    const trashed = await softDeleteNote(id);
    if (!trashed) return NextResponse.json({ error: "Note not found" }, { status: 404 });
    await logAction("delete_note", { id }, "Moved to Trash");
    return NextResponse.json({ trashed: true, note: trashed });
  }

  const res = await runRegisteredTool("delete_note", { id }, auth);
  return NextResponse.json(res, { status: res.ok ? 200 : 400 });
}
