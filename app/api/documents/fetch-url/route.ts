import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { ingestUrlAsDocument } from "@/lib/integrations/documents";
import { logAction } from "@/lib/integrations/memory";

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = z.object({ url: z.string().url() }).safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Valid URL is required" }, { status: 400 });

  try {
    const document = await ingestUrlAsDocument(parsed.data.url);
    await logAction("fetch_url", { url: parsed.data.url }, `Ingested "${document.name}"`);
    return NextResponse.json({ document });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Failed to fetch URL" }, { status: 400 });
  }
}
