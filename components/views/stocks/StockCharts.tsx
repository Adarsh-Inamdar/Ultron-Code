"use client";

import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { rsi, sma } from "@/lib/indicators";
import { fmtCompact, fmtShortDate } from "@/lib/time";
import type { Candle } from "@/lib/types";
import { cn } from "@/lib/utils";

const UP = "#16A34A";
const DOWN = "#DC2626";
const AXIS = { fontSize: 10, fill: "#5B6785", fontFamily: "var(--font-jetbrains)" };
const RANGES = { "3M": 63, "6M": 126, "1Y": 252 } as const;

interface Row {
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  range: [number, number];
  sma50: number | null;
  sma200: number | null;
  rsi: number | null;
}

interface CandleShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: Row;
}

/** Draws wick + body inside the [low, high] range bar Recharts gives us. */
function CandleShape({ x = 0, y = 0, width = 0, height = 0, payload }: CandleShapeProps) {
  if (!payload) return null;
  const { o, c, h, l } = payload;
  const span = h - l || 1;
  const py = (v: number) => y + ((h - v) / span) * height;
  const color = c >= o ? UP : DOWN;
  const bodyTop = py(Math.max(o, c));
  const bodyH = Math.max(1, Math.abs(py(o) - py(c)));
  const cx = x + width / 2;
  const bw = Math.max(1.5, width * 0.7);
  return (
    <g>
      <line x1={cx} x2={cx} y1={y} y2={y + height} stroke={color} strokeWidth={1} />
      <rect x={cx - bw / 2} y={bodyTop} width={bw} height={bodyH} fill={color} rx={0.5} />
    </g>
  );
}

const tipStyle = { background: "#0E1424", border: "none", borderRadius: 12, color: "#fff", fontSize: 12 };
const dateLabel = (d: unknown) => fmtShortDate(`${String(d)}T12:00:00+05:30`);

export function StockCharts({ candles }: { candles: Candle[] }) {
  const [range, setRange] = useState<keyof typeof RANGES>("6M");

  const rows = useMemo<Row[]>(() => {
    const closes = candles.map((c) => c.c);
    const s50 = sma(closes, 50);
    const s200 = sma(closes, 200);
    const r = rsi(closes, 14);
    return candles.map((c, i) => ({ ...c, range: [c.l, c.h], sma50: s50[i], sma200: s200[i], rsi: r[i] }));
  }, [candles]);

  const shown = rows.slice(-RANGES[range]);
  const lo = Math.min(...shown.map((r) => r.l));
  const hi = Math.max(...shown.map((r) => r.h));
  const pad = (hi - lo) * 0.06;

  return (
    <div className="mt-4 rounded-2xl border border-line bg-white p-3">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex gap-3 font-mono text-[10px] text-[#5B6785]">
          <span className="flex items-center gap-1">
            <span className="h-0.5 w-3 rounded bg-volt" /> 50-DMA
          </span>
          <span className="flex items-center gap-1">
            <span className="h-0.5 w-3 rounded bg-ember" /> 200-DMA
          </span>
        </div>
        <div className="flex rounded-full border border-line p-0.5">
          {(Object.keys(RANGES) as (keyof typeof RANGES)[]).map((k) => (
            <button key={k} onClick={() => setRange(k)} className={cn("rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold", range === k ? "bg-ink text-white" : "text-[#5B6785]")}>
              {k}
            </button>
          ))}
        </div>
      </div>

      <div className="h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={shown} syncId="stock" margin={{ top: 6, right: 4, left: -4, bottom: 0 }} barCategoryGap={1}>
            <CartesianGrid stroke="#EEF0F6" vertical={false} />
            <XAxis dataKey="t" hide />
            <YAxis domain={[lo - pad, hi + pad]} tick={AXIS} tickLine={false} axisLine={false} width={52} tickFormatter={(n: number) => n.toFixed(n > 1000 ? 0 : 1)} orientation="right" />
            <Tooltip
              contentStyle={tipStyle}
              labelStyle={{ color: "#9FB0D6", fontSize: 10 }}
              labelFormatter={dateLabel}
              formatter={(v, name, item) => {
                if (name === "range") {
                  const p = (item as { payload?: Row }).payload;
                  return p ? [`O ${p.o} · H ${p.h} · L ${p.l} · C ${p.c}`, "OHLC"] : ["", ""];
                }
                return [Number(v).toFixed(2), name === "sma50" ? "50-DMA" : "200-DMA"];
              }}
            />
            <Bar dataKey="range" shape={<CandleShape />} isAnimationActive={false} />
            <Line type="monotone" dataKey="sma50" stroke="#2E6BFF" strokeWidth={1.8} dot={false} isAnimationActive={false} connectNulls />
            <Line type="monotone" dataKey="sma200" stroke="#FF7A1A" strokeWidth={1.4} strokeDasharray="4 3" dot={false} isAnimationActive={false} connectNulls />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-1 h-[64px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={shown} syncId="stock" margin={{ top: 0, right: 4, left: -4, bottom: 0 }} barCategoryGap={1}>
            <XAxis dataKey="t" hide />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} width={52} orientation="right" tickFormatter={(n: number) => fmtCompact(n)} tickCount={2} />
            <Tooltip contentStyle={tipStyle} labelFormatter={dateLabel} formatter={(v) => [fmtCompact(Number(v)), "Volume"]} />
            <Bar dataKey="v" fill="#C7CEDF" isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-2 h-[90px]">
        <div className="hud-label px-1 text-[#5B6785]">RSI (14)</div>
        <ResponsiveContainer width="100%" height="85%">
          <LineChart data={shown} syncId="stock" margin={{ top: 4, right: 4, left: -4, bottom: 0 }}>
            <XAxis dataKey="t" tick={AXIS} tickLine={false} axisLine={false} minTickGap={40} tickFormatter={(d: string) => fmtShortDate(`${d}T12:00:00+05:30`)} />
            <YAxis domain={[0, 100]} ticks={[30, 70]} tick={AXIS} tickLine={false} axisLine={false} width={52} orientation="right" />
            <ReferenceLine y={70} stroke="#DC2626" strokeDasharray="3 3" strokeOpacity={0.5} />
            <ReferenceLine y={30} stroke="#16A34A" strokeDasharray="3 3" strokeOpacity={0.5} />
            <Tooltip contentStyle={tipStyle} labelFormatter={dateLabel} formatter={(v) => [Number(v).toFixed(1), "RSI"]} />
            <Line type="monotone" dataKey="rsi" stroke="#7C3AED" strokeWidth={1.6} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
