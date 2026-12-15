import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth-guard";
import { summarize } from "@/lib/indicators";
import { getMarket } from "@/lib/integrations/market";
import { runRegisteredTool } from "@/lib/tools/registry";

// Research data only — this route never places orders.
const Query = z.object({
  ticker: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9.&-]{1,15}$/, "Invalid ticker"),
  exchange: z.enum(["NSE", "BSE", "NASDAQ", "NYSE"]).default("NSE"),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const params = Object.fromEntries(new URL(req.url).searchParams);
  const parsed = Query.safeParse(params);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Bad request" }, { status: 400 });
  }
  const market = getMarket();
  try {
    const snapshot = await market.getSnapshot(parsed.data.ticker, parsed.data.exchange);
    return NextResponse.json({ mode: market.mode, snapshot, summary: summarize(snapshot.candles) });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Market data provider unavailable" },
      { status: 502 },
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;

  const parsed = Query.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid ticker or exchange" }, { status: 400 });
  }

  const res = await runRegisteredTool("analyse_stock", parsed.data, auth);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json(res.result);
}
