import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth-guard";
import { reembedAllNotes } from "@/lib/integrations/notes";
import { logAction } from "@/lib/integrations/memory";

export async function POST() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const res = await reembedAllNotes();
  await logAction("reembed_notes", {}, `Embedded ${res.embedded}/${res.total} notes`);
  return NextResponse.json(res);
}
