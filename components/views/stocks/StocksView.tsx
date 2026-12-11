"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Plus, Sparkles, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { GlassPanel } from "@/components/ultron/GlassPanel";
import { PageHeader } from "@/components/ultron/PageHeader";
import { ScreenCard, Tile } from "@/components/ultron/ScreenCard";
import { ModeBadge } from "@/components/ultron/StepChip";
import { toast } from "@/components/ultron/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { IndicatorSummary } from "@/lib/indicators";
import { pop, stagger } from "@/lib/motion";
import { actions, useUltron } from "@/lib/store";
import { fmtCompact, fmtRelative } from "@/lib/time";
import type { IntegrationMode, StockSnapshot, WatchItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { StockCharts } from "./StockCharts";

interface Loaded {
  mode: IntegrationMode;
  snapshot: StockSnapshot;
  summary: IndicatorSummary;
}

const EXCHANGES = ["NSE", "BSE", "NASDAQ", "NYSE"] as const;
const keyOf = (t: string, e: string) => `${t}:${e}`;

export function StocksView() {
  const localWatchlist = useUltron((s) => s.watchlist);
  const [watchlist, setWatchlist] = useState<WatchItem[]>(localWatchlist);
  const [data, setData] = useState<Record<string, Loaded | "error">>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [ticker, setTicker] = useState("");
  const [exchange, setExchange] = useState<(typeof EXCHANGES)[number]>("NSE");

  useEffect(() => {
    fetch("/api/watchlist")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { watchlist?: WatchItem[] } | null) => {
        if (j?.watchlist?.length) setWatchlist(j.watchlist);
      })
      .catch(() => {});
  }, []);

  const inflight = useRef(new Set<string>());
  useEffect(() => {
    watchlist.forEach((w) => {
      const k = keyOf(w.ticker, w.exchange);
      if (inflight.current.has(k)) return;
      inflight.current.add(k);
      fetch(`/api/stocks?ticker=${encodeURIComponent(w.ticker)}&exchange=${w.exchange}`)
        .then(async (r) => {
          if (!r.ok) throw new Error((await r.json()).error);
          return r.json() as Promise<Loaded>;
        })
        .then((d) => setData((prev) => ({ ...prev, [k]: d })))
        .catch(() => setData((prev) => ({ ...prev, [k]: "error" })));
    });
  }, [watchlist]);

  const activeKey = selected && watchlist.some((w) => keyOf(w.ticker, w.exchange) === selected) ? selected : watchlist[0] ? keyOf(watchlist[0].ticker, watchlist[0].exchange) : null;
  const active = activeKey ? data[activeKey] : undefined;
  const mode: IntegrationMode = active && active !== "error" ? active.mode : "demo";

  const addTicker = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = ticker.trim().toUpperCase();
    if (!/^[A-Za-z0-9.&-]{1,15}$/.test(clean)) return toast("Enter a valid ticker", "error");
    const res = await fetch("/api/watchlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticker: clean, exchange }),
    });
    if (res.ok) {
      const j = (await res.json()) as { item: WatchItem };
      setWatchlist((prev) => (prev.some((w) => w.ticker === j.item.ticker && w.exchange === j.item.exchange) ? prev : [...prev, j.item]));
      actions.addWatch(clean, exchange);
      setSelected(keyOf(clean, exchange));
      setTicker("");
    }
  };

  const removeTicker = async (w: WatchItem) => {
    setWatchlist((prev) => prev.filter((x) => x.id !== w.id));
    actions.removeWatch(w.id);
    await fetch(`/api/watchlist?id=${encodeURIComponent(w.id)}`, { method: "DELETE" }).catch(() => {});
  };

  return (
    <div>
      <PageHeader label="Module · Stocks" title="Market Research" mode={mode} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <GlassPanel label="Watchlist" title={`${watchlist.length} tickers`} className="h-fit">
          <form onSubmit={addTicker} className="mb-3 space-y-2">
            <div className="flex gap-2">
              <Input value={ticker} onChange={(e) => setTicker(e.target.value)} placeholder="Ticker e.g. HDFCBANK" className="h-10 uppercase text-white placeholder:normal-case" />
              <Button type="submit" size="icon" className="size-10 shrink-0" aria-label="Add ticker">
                <Plus />
              </Button>
            </div>
            <div className="flex gap-1 rounded-xl border border-white/15 p-1">
              {EXCHANGES.map((x) => (
                <button type="button" key={x} onClick={() => setExchange(x)} className={cn("flex-1 rounded-lg py-1 font-mono text-[10px] font-bold", exchange === x ? "bg-white text-ink" : "text-mist")}>
                  {x}
                </button>
              ))}
            </div>
          </form>
          <motion.div variants={stagger(0.04)} initial="hidden" animate="show" className="space-y-1.5">
            {watchlist.map((w) => {
              const k = keyOf(w.ticker, w.exchange);
              const d = data[k];
              const ok = d && d !== "error";
              const pct = ok ? d.summary.changePct : 0;
              return (
                <motion.div
                  key={w.id}
                  variants={pop}
                  className={cn("group flex cursor-pointer items-center gap-3 rounded-2xl border px-3 py-2.5 transition", k === activeKey ? "border-ember/60 bg-ember/10" : "border-transparent hover:bg-white/5")}
                  onClick={() => setSelected(k)}
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-heading text-sm font-bold text-white">{w.ticker}</div>
                    <div className="hud-label text-[9px]! text-mist">{w.exchange}</div>
                  </div>
                  {d === "error" ? (
                    <span className="text-xs text-danger">error</span>
                  ) : ok ? (
                    <div className="text-right font-mono text-xs tabular-nums">
                      <div className="text-white">{d.summary.last.toLocaleString("en-IN", { maximumFractionDigits: 2 })}</div>
                      <div className={pct >= 0 ? "text-ok" : "text-danger"}>
                        {pct >= 0 ? "+" : ""}
                        {pct.toFixed(2)}%
                      </div>
                    </div>
                  ) : (
                    <Loader2 className="size-4 animate-spin text-mist" />
                  )}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      void removeTicker(w);
                    }}
                    aria-label={`Remove ${w.ticker}`}
                    className="text-mist opacity-0 transition hover:text-danger group-hover:opacity-100 max-md:opacity-100"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </motion.div>
              );
            })}
          </motion.div>
        </GlassPanel>

        <div className="min-w-0">
          {!activeKey && <GlassPanel title="Add a ticker to start" />}
          {active === "error" && <GlassPanel title="Couldn't load this ticker" label="Error" />}
          {activeKey && !active && (
            <div className="glass grid h-80 place-items-center">
              <Loader2 className="size-6 animate-spin text-ion" />
            </div>
          )}
          {active && active !== "error" && <Detail key={activeKey} d={active} />}
          <Disclaimer />
        </div>
      </div>
    </div>
  );
}

function Detail({ d }: { d: Loaded }) {
  const { snapshot: s, summary: m } = d;
  const [noteText, setNoteText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const sym = s.currency === "INR" ? "₹" : "$";
  const price = (n: number | null) => (n == null ? "—" : `${sym}${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);

  const analyse = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/stocks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticker: s.ticker, exchange: s.exchange }),
      });
      const j = (await res.json()) as { noteText?: string; error?: string };
      if (res.ok && j.noteText) {
        setNoteText(j.noteText);
        toast("Research note saved to Notes");
      } else {
        toast(j.error || "Analysis failed", "error");
      }
    } catch {
      toast("Network error running analysis", "error");
    }
    setLoading(false);
  };

  return (
    <ScreenCard url={`research.ultron/${s.exchange.toLowerCase()}/${s.ticker.toLowerCase()}`} badge={<ModeBadge mode={d.mode} />}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <div className="hud-label text-[#5B6785]">
            {s.exchange} · {s.ticker}
          </div>
          <h2 className="font-heading text-xl font-bold text-ink sm:text-2xl">{s.name}</h2>
        </div>
        <div className="text-right">
          <div className="font-heading text-2xl font-bold tabular-nums text-ink sm:text-3xl">{price(m.last)}</div>
          <div className={cn("font-mono text-sm font-bold", m.changePct >= 0 ? "text-ok" : "text-danger")}>
            {m.changePct >= 0 ? "+" : ""}
            {(m.last - m.prevClose).toFixed(2)} ({m.changePct >= 0 ? "+" : ""}
            {m.changePct.toFixed(2)}%)
          </div>
        </div>
      </div>

      <StockCharts candles={s.candles} />

      <motion.div variants={stagger(0.04)} initial="hidden" animate="show" className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="RSI (14)" value={m.rsi14 == null ? "—" : m.rsi14.toFixed(1)} tone={m.rsi14 != null && m.rsi14 >= 70 ? "warn" : m.rsi14 != null && m.rsi14 <= 30 ? "warn" : undefined} />
        <Stat label="SMA 50" value={price(m.sma50)} />
        <Stat label="SMA 200" value={price(m.sma200)} />
        <Stat label="Volume" value={fmtCompact(m.lastVolume)} sub={`${(m.lastVolume / m.avgVolume20).toFixed(1)}× 20d avg`} />
        <Stat label="52W range" value={`${Math.round(m.change52wLow)}–${Math.round(m.change52wHigh)}`} />
      </motion.div>

      <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_1fr]">
        <Tile>
          <div className="mb-2 flex items-center justify-between">
            <span className="hud-label text-[#5B6785]">Research note</span>
            <Button size="sm" onClick={analyse} disabled={loading}>
              {loading ? <Loader2 className="animate-spin" /> : <Sparkles />} Analyse
            </Button>
          </div>
          <AnimatePresence mode="wait">
            {noteText ? (
              <motion.div key="note" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="whitespace-pre-wrap text-sm leading-relaxed text-[#3B4560]">
                {noteText}
              </motion.div>
            ) : (
              <p className="text-sm text-[#5B6785]">Press Analyse for a neutral note on trend, key levels, risks and what to watch — based only on the computed numbers above.</p>
            )}
          </AnimatePresence>
        </Tile>
        <Tile>
          <span className="hud-label text-[#5B6785]">Recent headlines</span>
          <ul className="mt-2 divide-y divide-line">
            {s.news.map((n) => (
              <li key={n.title} className="py-2.5">
                <div className="text-sm font-medium text-ink">{n.title}</div>
                <div className="font-mono text-[11px] text-[#5B6785]">
                  {n.source} · {fmtRelative(n.publishedAt)}
                </div>
              </li>
            ))}
            {s.news.length === 0 && <li className="py-4 text-xs text-[#5B6785]">No recent headlines from provider.</li>}
          </ul>
        </Tile>
      </div>
    </ScreenCard>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "warn" }) {
  return (
    <motion.div variants={pop}>
      <Tile className="p-3">
        <div className="hud-label text-[#5B6785]">{label}</div>
        <div className={cn("mt-1 font-heading text-lg font-bold tabular-nums text-ink", tone === "warn" && "text-ember")}>{value}</div>
        {sub && <div className="font-mono text-[10px] text-[#5B6785]">{sub}</div>}
      </Tile>
    </motion.div>
  );
}

function Disclaimer() {
  return (
    <div className="hud-label mt-4 flex items-center justify-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-center text-mist">
      <TriangleAlert className="size-3.5 shrink-0 text-ember" />
      Research only · Not financial advice · Ultron never places orders
    </div>
  );
}
