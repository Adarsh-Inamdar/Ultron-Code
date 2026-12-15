import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { embedMemoryInSupabase } from "@/lib/integrations/embeddings";
import { addMemory, deleteMemory, getMemoryMode, listMemories, logAction, updateMemory } from "@/lib/integrations/memory";

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const memories = await listMemories();
  return NextResponse.json({ mode: getMemoryMode(), memories });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = z.object({ key: z.string().trim().min(1), value: z.string().trim().min(1) }).safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Key and value are required" }, { status: 400 });

  const item = await addMemory(parsed.data.key, parsed.data.value);
  void embedMemoryInSupabase(item.id, item.key, item.value);
  await logAction("remember", { key: item.key }, "Memory saved");
  return NextResponse.json({ memory: item });
}

export async function PATCH(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = z
    .object({ id: z.string().min(1), key: z.string().trim().min(1), value: z.string().trim().min(1) })
    .safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid memory update" }, { status: 400 });

  const updated = await updateMemory(parsed.data.id, parsed.data.key, parsed.data.value);
  if (!updated) return NextResponse.json({ error: "Memory not found" }, { status: 404 });
  void embedMemoryInSupabase(updated.id, updated.key, updated.value);
  return NextResponse.json({ memory: updated });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  const ok = await deleteMemory(id);
  await logAction("forget", { id }, ok ? "Memory deleted" : "Not found", ok);
  return NextResponse.json({ ok });
}
