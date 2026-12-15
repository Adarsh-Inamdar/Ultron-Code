"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, Phone, PhoneCall, PhoneIncoming, PhoneMissed, Save, X } from "lucide-react";
import { useState } from "react";
import { GlassPanel } from "@/components/ultron/GlassPanel";
import { PageHeader } from "@/components/ultron/PageHeader";
import { ScreenCard, Tile } from "@/components/ultron/ScreenCard";
import { ModeBadge, StepChip } from "@/components/ultron/StepChip";
import { toast } from "@/components/ultron/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { pop, stagger } from "@/lib/motion";
import { actions, useUltron } from "@/lib/store";
import { fmtDuration, fmtRelative, fmtTime } from "@/lib/time";
import type { CallIntent, CallRecord, IntegrationMode, LiveCall } from "@/lib/types";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";

const INTENT_STYLE: Record<CallIntent, string> = {
  "Brand deal": "bg-ember/15 text-[#C2520A]",
  Personal: "bg-volt/10 text-volt",
  Spam: "bg-danger/10 text-danger",
  Other: "bg-[#EEF0F6] text-[#5B6785]",
};
const FILTERS = ["All", "Brand deal", "Personal", "Spam"] as const;

export function CallsView({ log, live, mode }: { log: CallRecord[]; live: LiveCall | null; mode: IntegrationMode }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const shown = filter === "All" ? log : log.filter((c) => c.intent === filter);

  return (
    <div>
      <PageHeader label="Module · Calls" title="AI Receptionist" mode={mode} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <AnimatePresence>{live && <LiveCallCard call={live} />}</AnimatePresence>
          <ScreenCard url="calls.ultron.local/log" badge={<ModeBadge mode={mode} />}>
            <div className="mb-4 flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={cn("rounded-full border px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider transition", filter === f ? "border-ink bg-ink text-white" : "border-line bg-white text-[#5B6785] hover:text-ink")}
                >
                  {f}
                </button>
              ))}
            </div>
            <motion.div key={filter} variants={stagger(0.04)} initial="hidden" animate="show" className="space-y-3">
              {shown.map((c) => (
                <CallRow key={c.id} c={c} />
              ))}
              {shown.length === 0 && <p className="py-6 text-center text-sm text-[#5B6785]">No calls in this category yet.</p>}
            </motion.div>
          </ScreenCard>
        </div>
        <ReceptionistSettings />
      </div>
    </div>
  );
}

function CallRow({ c }: { c: CallRecord }) {
  const [confirm, setConfirm] = useState(false);
  const paused = useUltron((s) => s.settings.paused);
  return (
    <motion.div variants={pop}>
      <Tile>
        <div className="flex flex-wrap items-start gap-3">
          <div className={cn("grid size-10 shrink-0 place-items-center rounded-xl", c.missed ? "bg-danger/10 text-danger" : "bg-paper text-ink")}>
            {c.missed ? <PhoneMissed className="size-4" /> : <PhoneIncoming className="size-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-heading font-bold text-ink">{c.caller}</span>
              <span className={cn("rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider", INTENT_STYLE[c.intent])}>{c.intent}</span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[#5B6785]">
              {c.number} · {fmtTime(c.startedAt)} · {fmtRelative(c.startedAt)} · {c.missed ? "missed" : fmtDuration(c.durationSec)}
            </div>
            <p className="mt-1.5 text-sm text-[#3B4560]">
              <span className="hud-label mr-1.5 text-ember">AI summary</span>
              {c.summary}
            </p>
          </div>
          {c.intent !== "Spam" && !confirm && (
            <Button size="sm" variant="secondary" className="border-line" onClick={() => setConfirm(true)}>
              <Phone /> Call back
            </Button>
          )}
        </div>
        <AnimatePresence>
          {confirm && (
            <motion.div variants={pop} initial="hidden" animate="show" exit={{ opacity: 0 }} className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-ember/40 bg-[#FFF6EE] p-3">
              <span className="flex-1 text-sm text-ink">
                Start a call to <b>{c.caller}</b> ({c.number})?
              </span>
              <Button
                size="sm"
                onClick={async () => {
                  if (paused) return toast("Ultron is paused — tools are off", "error");
                  const res = await fetch("/api/calls", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ to: c.number, callerName: c.caller, approveNow: true }),
                  });
                  const j = (await res.json().catch(() => ({}))) as { result?: { message?: string } };
                  toast(j.result?.message || `Calling ${c.caller.split(" ")[0]}`);
                  setConfirm(false);
                }}
              >
                <Check /> Approve
              </Button>
              <Button size="sm" variant="destructive" onClick={() => setConfirm(false)}>
                <X /> Cancel
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </Tile>
    </motion.div>
  );
}

function LiveCallCard({ call }: { call: LiveCall }) {
  const now = useNow(1000);
  const elapsed = now ? Math.max(0, Math.floor((now - new Date(call.startedAt).getTime()) / 1000)) : 0;
  return (
    <motion.div variants={pop} initial="hidden" animate="show" exit={{ opacity: 0, scale: 0.95 }} className="glass relative overflow-hidden border-ok/40! p-5">
      <div className="pointer-events-none absolute -right-20 -top-20 size-60 rounded-full bg-ok/15 blur-3xl" />
      <div className="flex flex-wrap items-center gap-4">
        <div className="relative grid size-12 place-items-center rounded-full bg-ok/20 text-ok">
          <PhoneCall className="size-5" />
          <span className="absolute inset-0 animate-ping rounded-full border border-ok/50" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <StepChip tone="green">Live call</StepChip>
            <span className="font-mono text-xs tabular-nums text-mist">{fmtDuration(elapsed)}</span>
          </div>
          <div className="mt-1 font-heading text-lg font-bold text-white">{call.caller}</div>
          <div className="font-mono text-[11px] text-mist">{call.number} · Ultron is answering</div>
        </div>
        <div className="flex h-12 items-center gap-[3px]" aria-hidden>
          {Array.from({ length: 28 }, (_, i) => (
            <span
              key={i}
              className="wave-bar w-[3px] rounded-full"
              style={{
                height: `${30 + ((i * 37) % 70)}%`,
                background: i % 3 ? "#3CC8FF" : "#FF7A1A",
                animationDelay: `${(i % 7) * -0.13}s`,
                animationDuration: `${0.7 + ((i * 13) % 6) / 10}s`,
              }}
            />
          ))}
        </div>
      </div>
      <p className="mt-3 rounded-2xl bg-white/5 px-4 py-2.5 font-heading text-sm text-[#DCE5FA]">{call.transcriptTail}</p>
    </motion.div>
  );
}

function ReceptionistSettings() {
  const [greeting, setGreeting] = useState("Hi, this is Ultron, an AI assistant. The creator can't take the call right now. How can I help?");
  const [from, setFrom] = useState("10:00");
  const [to, setTo] = useState("19:00");
  const [collect, setCollect] = useState<string[]>(["Name", "Company", "Reason for call", "Budget (brand deals)"]);
  const [forward, setForward] = useState("Family members, or a brand deal above ₹1L");
  const OPTIONS = ["Name", "Company", "Reason for call", "Budget (brand deals)", "Callback time", "Email"];

  const discloses = /\bAI\b|artificial intelligence/i.test(greeting);

  return (
    <GlassPanel label="Receptionist" title="Call settings" className="h-fit space-y-4">
      <label className="block">
        <span className="hud-label text-mist">Greeting</span>
        <Textarea value={greeting} onChange={(e) => setGreeting(e.target.value)} className="mt-1 min-h-24 text-white" />
        {!discloses && <span className="mt-1 block text-xs text-danger">The greeting must say it&apos;s an AI assistant.</span>}
      </label>
      <div>
        <span className="hud-label text-mist">Business hours (IST)</span>
        <div className="mt-1 grid grid-cols-2 gap-2">
          <Input type="time" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 text-white" aria-label="From" />
          <Input type="time" value={to} onChange={(e) => setTo(e.target.value)} className="h-10 text-white" aria-label="To" />
        </div>
      </div>
      <div>
        <span className="hud-label text-mist">What to collect</span>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {OPTIONS.map((o) => {
            const on = collect.includes(o);
            return (
              <button
                key={o}
                onClick={() => setCollect(on ? collect.filter((x) => x !== o) : [...collect, o])}
                aria-pressed={on}
                className={cn("rounded-full border px-3 py-1 text-xs font-medium transition", on ? "border-ember bg-ember/15 text-ember-soft" : "border-white/15 text-mist hover:text-white")}
              >
                {o}
              </button>
            );
          })}
        </div>
      </div>
      <label className="block">
        <span className="hud-label text-mist">Forward to me when</span>
        <Input value={forward} onChange={(e) => setForward(e.target.value)} className="mt-1 h-10 text-white" />
      </label>
      <Button
        className="w-full"
        disabled={!discloses}
        onClick={() => {
          actions.log("update_receptionist", { from, to, collect, forward }, "Saved");
          toast("Receptionist settings saved");
        }}
      >
        <Save /> Save settings
      </Button>
    </GlassPanel>
  );
}
