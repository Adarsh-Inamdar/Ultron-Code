import { NextResponse } from "next/server";
import JSZip from "jszip";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { listAutomations } from "@/lib/integrations/automations";
import { listDocuments } from "@/lib/integrations/documents";
import { addMemory, addTask, listMemories, listTasks, logAction, setServerSetting } from "@/lib/integrations/memory";
import { listNotes, saveNote } from "@/lib/integrations/notes";

export async function buildBackupSnapshot() {
  const [notes, tasks, memories, automations, documents] = await Promise.all([
    listNotes({ limit: 500 }),
    listTasks(),
    listMemories(),
    listAutomations(),
    listDocuments(),
  ]);

  const json = {
    exportedAt: new Date().toISOString(),
    version: "2.0",
    notes,
    tasks,
    memories,
    automations,
    documents: documents.map((d) => ({
      id: d.id,
      name: d.name,
      mime: d.mime,
      sizeBytes: d.sizeBytes,
      storagePath: d.storagePath,
      pages: d.pages,
      createdAt: d.createdAt,
    })),
  };

  return { json, notes };
}

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const { json, notes } = await buildBackupSnapshot();
  const zip = new JSZip();
  zip.file("ultron-backup.json", JSON.stringify(json, null, 2));

  const notesFolder = zip.folder("notes");
  for (const n of notes) {
    const slug = (n.title || n.id).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
    notesFolder?.file(
      `${n.createdAt.slice(0, 10)}-${slug || n.id}.md`,
      `---\ntitle: "${n.title.replace(/"/g, '\\"')}"\nkind: ${n.kind}\ntags: [${n.tags.join(", ")}]\n---\n\n${n.body}\n`,
    );
  }

  const now = new Date().toISOString();
  await setServerSetting("lastBackupDate", now);
  await logAction("download_backup", { notes: notes.length, tasks: json.tasks.length }, "Backup exported");

  const buf = await zip.generateAsync({ type: "nodebuffer" });
  return new Response(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="ultron-backup-${now.slice(0, 10)}.zip"`,
    },
  });
}

const BackupSchema = z.object({
  dryRun: z.boolean().default(true),
  backup: z.object({
    notes: z.array(z.record(z.string(), z.unknown())).default([]),
    tasks: z.array(z.record(z.string(), z.unknown())).default([]),
    memories: z.array(z.record(z.string(), z.unknown())).default([]),
  }),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = BackupSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid backup JSON format" }, { status: 400 });

  const { dryRun, backup } = parsed.data;
  const preview = {
    notesCount: backup.notes.length,
    tasksCount: backup.tasks.length,
    memoriesCount: backup.memories.length,
  };

  if (dryRun) {
    return NextResponse.json({ dryRun: true, preview });
  }

  let restoredNotes = 0;
  for (const n of backup.notes.slice(0, 200)) {
    if (typeof n.body === "string" && n.body.trim()) {
      await saveNote({
        title: typeof n.title === "string" ? n.title : undefined,
        body: n.body,
        tags: Array.isArray(n.tags) ? n.tags.map(String) : [],
        enrichNow: false,
      });
      restoredNotes++;
    }
  }

  let restoredTasks = 0;
  for (const t of backup.tasks.slice(0, 200)) {
    if (typeof t.title === "string" && t.title.trim()) {
      await addTask({
        title: t.title,
        dueAt: typeof t.dueAt === "string" ? t.dueAt : undefined,
        done: Boolean(t.done),
        source: typeof t.source === "string" ? t.source : "manual",
      });
      restoredTasks++;
    }
  }

  let restoredMemories = 0;
  for (const m of backup.memories.slice(0, 100)) {
    if (typeof m.key === "string" && typeof m.value === "string") {
      await addMemory(m.key, m.value);
      restoredMemories++;
    }
  }

  await logAction("restore_backup", { restoredNotes, restoredTasks, restoredMemories }, "Backup restored");
  return NextResponse.json({
    dryRun: false,
    restored: { notes: restoredNotes, tasks: restoredTasks, memories: restoredMemories },
  });
}
