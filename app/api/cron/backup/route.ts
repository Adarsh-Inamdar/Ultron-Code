import { NextResponse } from "next/server";
import { buildBackupSnapshot } from "@/app/api/backup/route";
import { requireCronAuth } from "@/lib/auth-guard";
import { logAction, setServerSetting } from "@/lib/integrations/memory";
import { getSupabaseAdmin } from "@/lib/supabase";

export async function GET(req: Request) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  const { json } = await buildBackupSnapshot();
  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json({ ok: true, mode: "demo", message: "Supabase not configured — skipped bucket upload." });
  }

  const filename = `ultron-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  const { error } = await sb.storage.from("backups").upload(filename, Buffer.from(JSON.stringify(json, null, 2)), {
    contentType: "application/json",
    upsert: false,
  });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Keep only the last 8 backups
  const { data: files } = await sb.storage.from("backups").list("", { sortBy: { column: "created_at", order: "desc" } });
  const toDelete = (files ?? []).slice(8).map((f) => f.name);
  if (toDelete.length > 0) {
    await sb.storage.from("backups").remove(toDelete);
  }

  await setServerSetting("lastBackupDate", new Date().toISOString());
  await logAction("weekly_backup", { filename, pruned: toDelete.length }, "Automatic backup saved");
  return NextResponse.json({ ok: true, filename, pruned: toDelete.length });
}
