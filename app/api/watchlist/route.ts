import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { addWatchItem, listWatchlist, removeWatchItem } from "@/lib/integrations/memory";

export async function GET() {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const watchlist = await listWatchlist();
  return NextResponse.json({ watchlist });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = z
    .object({
      ticker: z.string().trim().toUpperCase().regex(/^[A-Z0-9.&-]{1,15}$/),
      exchange: z.enum(["NSE", "BSE", "NASDAQ", "NYSE"]).default("NSE"),
    })
    .safeParse(await req.json().catch(() => ({})));

  if (!parsed.success) return NextResponse.json({ error: "Invalid ticker" }, { status: 400 });
  const item = await addWatchItem(parsed.data.ticker, parsed.data.exchange);
  return NextResponse.json({ item });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  await removeWatchItem(id);
  return NextResponse.json({ ok: true });
}
