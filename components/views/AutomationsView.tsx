"use client";

import { motion } from "framer-motion";
import { Check, Loader2, Play, Plus, Sparkles, Workflow } from "lucide-react";
import { useState } from "react";
import { GlassPanel } from "@/components/ultron/GlassPanel";
import { PageHeader } from "@/components/ultron/PageHeader";
import { ScreenCard, Tile } from "@/components/ultron/ScreenCard";
import { ModeBadge, StepChip } from "@/components/ultron/StepChip";
import { toast } from "@/components/ultron/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { pop, stagger } from "@/lib/motion";
import { fmtRelative } from "@/lib/time";
import type { AutomationItem, AutomationRun, IntegrationMode } from "@/lib/types";

export function AutomationsView({
  initialRules,
  initialRuns,
  mode,
}: {
  initialRules: AutomationItem[];
  initialRuns: AutomationRun[];
  mode: IntegrationMode;
}) {
  const [rules, setRules] = useState<AutomationItem[]>(initialRules);
  const [runs, setRuns] = useState<AutomationRun[]>(initialRuns);
  const [runningId, setRunningId] = useState<string | null>(null);

  const [promptText, setPromptText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [draft, setDraft] = useState<Omit<AutomationItem, "id" | "consecutiveFailures" | "lastRunAt" | "nextRunAt" | "createdAt"> | null>(null);

  const parseRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptText.trim()) return;
    setParsing(true);
    const res = await fetch("/api/automations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "parse", description: promptText.trim() }),
    });
    if (res.ok) {
      const j = (await res.json()) as { draft: typeof draft };
      setDraft(j.draft);
    }
    setParsing(false);
  };

  const saveDraft = async () => {
    if (!draft) return;
    const res = await fetch("/api/automations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", ...draft }),
    });
    if (res.ok) {
      const j = (await res.json()) as { automation: AutomationItem };
      setRules((prev) => [...prev, j.automation]);
      setDraft(null);
      setPromptText("");
      toast("Automation saved");
    }
  };

  const toggle = async (rule: AutomationItem, enabled: boolean) => {
    setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, enabled } : r)));
    await fetch("/api/automations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: rule.id, enabled }),
    });
    toast(`${rule.name} ${enabled ? "enabled" : "paused"}`, "info");
  };

  const runNow = async (rule: AutomationItem) => {
    setRunningId(rule.id);
    const res = await fetch("/api/automations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "run_now", id: rule.id }),
    });
    if (res.ok) {
      const j = (await res.json()) as { run: AutomationRun };
      setRuns((prev) => [j.run, ...prev]);
      toast(j.run.ok ? `${rule.name} ran successfully` : `Failed: ${j.run.error}`, j.run.ok ? "success" : "error");
    }
    setRunningId(null);
  };

  return (
    <div>
      <PageHeader label="Module · Automations" title="When X, Do Y, Send Z" mode={mode} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <ScreenCard url="automations.ultron/rules" badge={<ModeBadge mode={mode} />}>
          <form onSubmit={parseRule} className="mb-4 flex flex-col gap-2 sm:flex-row">
            <Input
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              placeholder="Describe a rule: e.g. 'Every Monday 9 AM summarise my YouTube stats into Notes'"
              className="h-10 flex-1 bg-white text-ink"
            />
            <Button type="submit" disabled={parsing || !promptText.trim()} className="h-10">
              {parsing ? <Loader2 className="animate-spin" /> : <Plus />} New rule
            </Button>
          </form>

          {draft && (
            <Tile className="mb-4 space-y-3 border-ember/50 bg-[#FFF6EE]">
              <div className="flex items-center justify-between">
                <span className="hud-label flex items-center gap-1.5 text-ember">
                  <Sparkles className="size-3.5" /> Confirm Automation Plan
                </span>
                <span className="font-heading text-sm font-bold text-ink">{draft.name}</span>
              </div>
              <div className="grid gap-2 text-xs sm:grid-cols-3">
                <div className="rounded-xl bg-white p-2.5">
                  <div className="hud-label text-[#5B6785]">WHEN</div>
                  <div className="mt-1 font-mono text-ink">
                    {draft.trigger.type === "schedule" ? `Cron ${draft.trigger.cron}` : `Event ${draft.trigger.event}`}
                  </div>
                </div>
                <div className="rounded-xl bg-white p-2.5">
                  <div className="hud-label text-[#5B6785]">DO</div>
                  <div className="mt-1 font-mono text-ink">
                    {draft.steps.map((s) => ("tool" in s ? s.tool : s.prompt.slice(0, 40))).join(" → ")}
                  </div>
                </div>
                <div className="rounded-xl bg-white p-2.5">
                  <div className="hud-label text-[#5B6785]">SEND</div>
                  <div className="mt-1 font-mono text-ink">
                    {Object.keys(draft.output).filter((k) => Boolean((draft.output as Record<string, unknown>)[k])).join(", ") || "note"}
                  </div>
                </div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={saveDraft}>
                  <Check className="size-3.5" /> Save rule
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                  Cancel
                </Button>
              </div>
            </Tile>
          )}

          <motion.div variants={stagger(0.04)} initial="hidden" animate="show" className="space-y-3">
            {rules.map((r) => (
              <motion.div key={r.id} variants={pop}>
                <Tile className="flex flex-wrap items-center gap-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-paper text-ember">
                    <Workflow className="size-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-heading font-bold text-ink">{r.name}</span>
                      <StepChip tone={r.trigger.type === "schedule" ? "orange" : "green"}>
                        {r.trigger.type === "schedule" ? `cron: ${r.trigger.cron}` : `event: ${r.trigger.event}`}
                      </StepChip>
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-[#5B6785]">
                      {r.steps.map((s) => ("tool" in s ? s.tool : "Gemini prompt")).join(" → ")}
                      {r.lastRunAt && ` · Last run ${fmtRelative(r.lastRunAt)}`}
                    </div>
                  </div>
                  <Button size="sm" variant="secondary" className="border-line" onClick={() => runNow(r)} disabled={runningId === r.id}>
                    {runningId === r.id ? <Loader2 className="animate-spin" /> : <Play className="size-3.5" />} Run now
                  </Button>
                  <Switch checked={r.enabled} onCheckedChange={(v) => toggle(r, v)} aria-label={`Toggle ${r.name}`} />
                </Tile>
              </motion.div>
            ))}
          </motion.div>
        </ScreenCard>

        <GlassPanel label="History" title="Recent runs" className="h-fit space-y-2.5">
          {runs.length === 0 ? (
            <p className="py-6 text-center text-sm text-mist">No automation runs yet. Click &ldquo;Run now&rdquo; on any recipe to test it.</p>
          ) : (
            runs.map((run) => {
              const name = rules.find((r) => r.id === run.automationId)?.name || "Rule";
              return (
                <div key={run.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-heading text-sm font-bold text-white">{name}</span>
                    <StepChip tone={run.ok ? "green" : "muted"}>{run.ok ? "OK" : "Failed"}</StepChip>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-mist">{run.summary || run.error}</p>
                  <div className="mt-1 font-mono text-[10px] text-mist/70">{fmtRelative(run.startedAt)}</div>
                </div>
              );
            })
          )}
        </GlassPanel>
      </div>
    </div>
  );
}
