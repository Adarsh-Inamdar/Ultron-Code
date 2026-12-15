"use client";

import { motion } from "framer-motion";
import { Clock, Eye, Timer, TrendingDown, TrendingUp, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CountUp } from "@/components/ultron/CountUp";
import { HudBar } from "@/components/ultron/HudBar";
import { PageHeader } from "@/components/ultron/PageHeader";
import { ScreenCard, Tile } from "@/components/ultron/ScreenCard";
import { ModeBadge } from "@/components/ultron/StepChip";
import { pop, stagger } from "@/lib/motion";
import { fmtCompact, fmtDuration, fmtNumber, fmtShortDate } from "@/lib/time";
import type { DailyStat, IntegrationMode, YouTubeOverview } from "@/lib/types";
import { cn } from "@/lib/utils";
import { YouTubeTabs } from "./YouTubeTabs";

const RANGES = [28, 60, 90] as const;
type Range = (typeof RANGES)[number];

function totals(days: DailyStat[]) {
  const views = days.reduce((a, d) => a + d.views, 0);
  const watch = days.reduce((a, d) => a + d.watchHours, 0);
  const subs = days.reduce((a, d) => a + d.subscribersGained, 0);
  const avd = days.length ? days.reduce((a, d) => a + d.avgViewDurationSec * d.views, 0) / Math.max(1, views) : 0;
  return { views, watch, subs, avd };
}

export function YouTubeView({ data, mode }: { data: YouTubeOverview; mode: IntegrationMode }) {
  const [range, setRange] = useState<Range>(28);
  const { channel, monetization } = data;

  const { cur, prev, series } = useMemo(() => {
    const d = data.daily;
    const cur = totals(d.slice(-range));
    const prev = totals(d.slice(-range * 2, -range));
    const win = d.slice(-range);
    const series: { date: string; views: number; subscribers: number }[] = [];
    let running = channel.subscribers - win.reduce((a, x) => a + x.subscribersGained, 0);
    for (const x of win) {
      running += x.subscribersGained;
      series.push({ date: x.date, views: x.views, subscribers: running });
    }
    return { cur, prev, series };
  }, [data.daily, range, channel.subscribers]);

  const delta = (a: number, b: number) => (b ? ((a - b) / b) * 100 : 0);

  return (
    <div>
      <PageHeader label="Module · YouTube" title="Channel Ops" mode={mode} />
      <ScreenCard url={`youtube.com/${channel.handle}`} badge={<ModeBadge mode={mode} />} bodyClassName="p-0 sm:p-0">
        {/* Banner + identity */}
        <div className="relative h-28 overflow-hidden sm:h-36">
          <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse at 20% 120%, #2E6BFF 0%, transparent 55%), radial-gradient(ellipse at 85% -10%, #FF7A1A 0%, transparent 50%), #0B1020" }} />
          <div className="absolute inset-0 opacity-70 [background-image:radial-gradient(1px_1px_at_10%_30%,#fff,transparent),radial-gradient(1px_1px_at_30%_70%,#fff,transparent),radial-gradient(1.5px_1.5px_at_55%_20%,#fff,transparent),radial-gradient(1px_1px_at_75%_60%,#fff,transparent),radial-gradient(1px_1px_at_90%_35%,#fff,transparent),radial-gradient(1px_1px_at_45%_85%,#fff,transparent)]" />
          <div className="absolute bottom-3 right-5 font-display text-lg uppercase tracking-tight text-white/90 sm:text-2xl">{channel.title}</div>
        </div>
        <div className="flex flex-wrap items-end gap-4 px-4 pb-4 sm:px-6">
          <div className="relative z-10 -mt-10 grid size-20 place-items-center rounded-full border-4 border-paper bg-[linear-gradient(135deg,#FF7A1A,#2E6BFF)] font-display text-lg text-white shadow-lg sm:size-24">
            {channel.avatarInitials}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-heading text-xl font-bold text-ink sm:text-2xl">{channel.title}</h2>
            <div className="mt-0.5 flex flex-wrap gap-x-3 font-mono text-xs text-[#5B6785]">
              <span>{channel.handle}</span>
              <span>
                <b className="text-ink">
                  <CountUp value={channel.subscribers} />
                </b>{" "}
                subscribers
              </span>
              <span>
                <b className="text-ink">{channel.videoCount}</b> videos
              </span>
            </div>
          </div>
          <div role="radiogroup" aria-label="Range" className="flex rounded-full border border-line bg-white p-1">
            {RANGES.map((r) => (
              <button
                key={r}
                role="radio"
                aria-checked={range === r}
                onClick={() => setRange(r)}
                className={cn("rounded-full px-3 py-1 font-mono text-[11px] font-bold tracking-wider transition", range === r ? "bg-ink text-white" : "text-[#5B6785] hover:text-ink")}
              >
                {r}D
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4 px-4 pb-6 sm:px-6">
          {/* KPIs */}
          <motion.div key={range} variants={stagger(0.05)} initial="hidden" animate="show" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi icon={<Eye />} label="Views" value={fmtCompact(cur.views)} delta={delta(cur.views, prev.views)} />
            <Kpi icon={<Clock />} label="Watch hours" value={fmtNumber(cur.watch)} delta={delta(cur.watch, prev.watch)} />
            <Kpi icon={<Users />} label="Subscribers" value={`+${fmtNumber(cur.subs)}`} delta={delta(cur.subs, prev.subs)} />
            <Kpi icon={<Timer />} label="Avg view duration" value={fmtDuration(cur.avd)} delta={delta(cur.avd, prev.avd)} />
          </motion.div>

          <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
            {/* Chart */}
            <Tile className="p-3 sm:p-4">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="hud-label text-[#5B6785]">Views & subscribers · last {range} days</span>
                <div className="flex gap-3 font-mono text-[10px] text-[#5B6785]">
                  <span className="flex items-center gap-1">
                    <span className="h-0.5 w-3 rounded bg-ember" /> Views
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-0.5 w-3 rounded bg-volt" /> Subs
                  </span>
                </div>
              </div>
              <div className="h-[240px] sm:h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={series} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="viewsFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#FF7A1A" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#FF7A1A" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#E3E6EF" strokeDasharray="3 4" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={(d: string) => fmtShortDate(`${d}T12:00:00+05:30`)} tick={{ fontSize: 10, fill: "#5B6785", fontFamily: "var(--font-jetbrains)" }} tickLine={false} axisLine={false} minTickGap={28} />
                    <YAxis yAxisId="v" tickFormatter={(n: number) => fmtCompact(n)} tick={{ fontSize: 10, fill: "#5B6785", fontFamily: "var(--font-jetbrains)" }} tickLine={false} axisLine={false} width={44} />
                    <YAxis yAxisId="s" orientation="right" hide domain={["dataMin - 200", "dataMax + 200"]} />
                    <Tooltip
                      contentStyle={{ background: "#0E1424", border: "none", borderRadius: 12, color: "#fff", fontSize: 12 }}
                      labelStyle={{ color: "#9FB0D6", fontFamily: "var(--font-jetbrains)", fontSize: 10 }}
                      labelFormatter={(d) => fmtShortDate(`${String(d)}T12:00:00+05:30`)}
                      formatter={(v, name) => [fmtNumber(Number(v)), name === "views" ? "Views" : "Subscribers"]}
                    />
                    <Area yAxisId="v" type="monotone" dataKey="views" stroke="#FF7A1A" strokeWidth={2.2} fill="url(#viewsFill)" />
                    <Line yAxisId="s" type="monotone" dataKey="subscribers" stroke="#2E6BFF" strokeWidth={2.2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Tile>

            {/* Monetization */}
            <Tile className="flex flex-col">
              <span className="hud-label text-[#5B6785]">Monetization (YPP)</span>
              <h3 className="mt-1 font-heading text-lg font-bold text-ink">Partner Program</h3>
              <div className="mt-4 space-y-5">
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <span className="text-sm font-medium text-ink">Subscribers</span>
                    <span className="font-mono text-xs text-[#5B6785]">
                      {fmtNumber(monetization.subscribers)} / {fmtNumber(monetization.subscribersGoal)}
                    </span>
                  </div>
                  <HudBar light value={monetization.subscribers / monetization.subscribersGoal} label={monetization.subscribers >= monetization.subscribersGoal ? "Goal reached ✓" : undefined} />
                </div>
                <div>
                  <div className="mb-1.5 flex items-baseline justify-between">
                    <span className="text-sm font-medium text-ink">Public watch hours</span>
                    <span className="font-mono text-xs text-[#5B6785]">
                      {fmtNumber(monetization.publicWatchHours12mo)} / {fmtNumber(monetization.watchHoursGoal)}
                    </span>
                  </div>
                  <HudBar light value={monetization.publicWatchHours12mo / monetization.watchHoursGoal} label={`${Math.round((monetization.publicWatchHours12mo / monetization.watchHoursGoal) * 100)}% · ${fmtNumber(Math.max(0, monetization.watchHoursGoal - monetization.publicWatchHours12mo))} hrs to go`} />
                </div>
              </div>
              <p className="mt-auto pt-4 text-xs text-[#5B6785]">Last 12 months, public videos only. Shorts views are tracked separately by YouTube.</p>
            </Tile>
          </div>

          <YouTubeTabs data={data} />
        </div>
      </ScreenCard>
    </div>
  );
}

function Kpi({ icon, label, value, delta }: { icon: React.ReactNode; label: string; value: string; delta: number }) {
  const up = delta >= 0;
  return (
    <motion.div variants={pop}>
      <Tile>
        <div className="flex items-center justify-between">
          <span className="hud-label text-[#5B6785]">{label}</span>
          <span className="text-[#5B6785] [&_svg]:size-4">{icon}</span>
        </div>
        <div className="mt-2 font-heading text-2xl font-bold tabular-nums text-ink sm:text-[28px]">{value}</div>
        <div className={cn("mt-1 flex items-center gap-1 font-mono text-[11px] font-bold", up ? "text-ok" : "text-danger")}>
          {up ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
          {up ? "+" : ""}
          {delta.toFixed(1)}% <span className="font-normal text-[#5B6785]">vs prev</span>
        </div>
      </Tile>
    </motion.div>
  );
}
