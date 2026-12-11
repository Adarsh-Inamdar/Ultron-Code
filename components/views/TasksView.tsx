"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  CalendarPlus,
  Check,
  Loader2,
  Moon,
  Plus,
  Radio,
  Repeat,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Highlight } from "@/components/ultron/Caption";
import { GlassPanel } from "@/components/ultron/GlassPanel";
import { PageHeader } from "@/components/ultron/PageHeader";
import { ScreenCard, Tile } from "@/components/ultron/ScreenCard";
import { ModeBadge, StepChip } from "@/components/ultron/StepChip";
import { toast } from "@/components/ultron/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { composeBriefing, type BriefingInput } from "@/lib/briefing";
import { pop, stagger } from "@/lib/motion";
import { actions, useUltron } from "@/lib/store";
import { fmtDay, fmtTime, isTodayIST } from "@/lib/time";
import type { IntegrationMode, TaskItem, TaskPriority } from "@/lib/types";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { useUltronVoice } from "@/lib/voice";

type ViewTab = "today" | "upcoming" | "overdue" | "projects" | "done";

interface ParsedDraft {
  title: string;
  dueAt?: string | null;
  remindAt?: string | null;
  priority: number;
  repeatRule?: string | null;
  project?: string | null;
}

const PRIORITY_STYLE: Record<number, string> = {
  1: "border-l-4 border-l-ember",
  2: "",
  3: "opacity-90",
};

export function TasksView({
  briefing,
  initialTasks,
  mode,
}: {
  briefing: BriefingInput;
  initialTasks: TaskItem[];
  mode: IntegrationMode;
}) {
  const settings = useUltron((s) => s.settings);
  const voice = useUltronVoice();

  const [tasks, setTasks] = useState<TaskItem[]>(initialTasks);
  const [view, setView] = useState<ViewTab>("today");
  const [quickText, setQuickText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parsedDraft, setParsedDraft] = useState<ParsedDraft | null>(null);

  const [lines, setLines] = useState<string[] | null>(null);
  const [loadingBriefing, setLoadingBriefing] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  // Evening recap & 3-question voice journal
  const [recapOpen, setRecapOpen] = useState(false);
  const [win, setWin] = useState("");
  const [drained, setDrained] = useState("");
  const [topPriority, setTopPriority] = useState("");
  const [savingRecap, setSavingRecap] = useState(false);

  useEffect(() => {
    fetch("/api/tasks")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { tasks?: TaskItem[] } | null) => {
        if (j?.tasks) setTasks(j.tasks);
      })
      .catch(() => {});
  }, []);

  const nowMs = useNow(60_000);

  const filtered = useMemo(() => {
    const endOfToday = new Date(nowMs || 0);
    endOfToday.setHours(23, 59, 59, 999);

    return tasks.filter((t) => {
      if (view === "done") return t.done;
      if (t.done) return false;
      if (view === "overdue") return Boolean(nowMs > 0 && t.dueAt && new Date(t.dueAt).getTime() < nowMs);
      if (view === "upcoming") return Boolean(nowMs > 0 && t.dueAt && new Date(t.dueAt).getTime() > endOfToday.getTime());
      if (view === "projects") return Boolean(t.project);
      // Today: due today, overdue, or unscheduled
      return !t.dueAt || nowMs === 0 || new Date(t.dueAt).getTime() <= endOfToday.getTime();
    });
  }, [nowMs, tasks, view]);

  const parseQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickText.trim()) return;
    setParsing(true);
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "parse", naturalText: quickText.trim() }),
    });
    if (res.ok) {
      const j = (await res.json()) as { parsed: ParsedDraft };
      setParsedDraft(j.parsed);
    }
    setParsing(false);
  };

  const confirmSaveTask = async () => {
    if (!parsedDraft) return;
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create",
        title: parsedDraft.title,
        dueAt: parsedDraft.dueAt || undefined,
        remindAt: parsedDraft.remindAt || parsedDraft.dueAt || undefined,
        priority: parsedDraft.priority as TaskPriority,
        repeatRule: parsedDraft.repeatRule || undefined,
        project: parsedDraft.project || undefined,
      }),
    });
    if (res.ok) {
      const j = (await res.json()) as { task: TaskItem };
      setTasks((prev) => [j.task, ...prev]);
      actions.addTask(j.task.title, j.task.dueAt, "manual");
      setQuickText("");
      setParsedDraft(null);
      toast("Task added");
    }
  };

  const toggleDone = async (t: TaskItem) => {
    const res = await fetch("/api/tasks", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: t.id, toggleDone: !t.done, done: !t.done }),
    });
    if (res.ok) {
      const j = (await res.json()) as { task: TaskItem; nextTask?: TaskItem | null };
      setTasks((prev) => {
        const next = prev.map((x) => (x.id === j.task.id ? j.task : x));
        return j.nextTask ? [j.nextTask, ...next] : next;
      });
      if (j.nextTask) toast(`Repeating task scheduled next: ${j.nextTask.title}`, "info");
    }
  };

  const removeTask = async (id: string) => {
    await fetch(`/api/tasks?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setTasks((prev) => prev.filter((t) => t.id !== id));
    toast("Task deleted", "info");
  };

  const blockTimeForTask = async (t: TaskItem) => {
    const start = t.dueAt && new Date(t.dueAt).getTime() > Date.now()
      ? t.dueAt
      : new Date(Date.now() + 2 * 3600000).toISOString();
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "block_time", taskId: t.id, title: t.title, start, minutes: 60 }),
    });
    if (res.ok) {
      toast(`Blocked 60m on Google Calendar for "${t.title}"`);
    } else {
      toast("Could not block calendar time", "error");
    }
  };

  const generateBriefing = async () => {
    setLoadingBriefing(true);
    try {
      const res = await fetch("/api/briefings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "morning" }),
      });
      if (res.ok) {
        const j = (await res.json()) as { lines: string[] };
        setLines(j.lines);
      } else {
        setLines(composeBriefing(briefing, tasks));
      }
    } catch {
      setLines(composeBriefing(briefing, tasks));
    }
    setLoadingBriefing(false);
  };

  const playBriefing = async () => {
    if (!lines) return;
    setSpeaking(true);
    const res = await voice.speak(lines.join(" "), settings.voiceSpeed);
    if (!res.played && res.error) {
      toast(res.error, res.demo ? "info" : "error");
    }
    setSpeaking(false);
  };

  const saveRecap = async () => {
    setSavingRecap(true);
    const res = await fetch("/api/briefings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "save_recap",
        win,
        drained,
        topPriority,
        createTopTask: Boolean(topPriority.trim()),
      }),
    });
    if (res.ok) {
      const j = (await res.json()) as { createdTask?: TaskItem | null };
      if (j.createdTask) setTasks((prev) => [j.createdTask!, ...prev]);
      setWin("");
      setDrained("");
      setTopPriority("");
      setRecapOpen(false);
      toast("Evening journal saved to Notes & top task queued");
    }
    setSavingRecap(false);
  };

  return (
    <div>
      <PageHeader
        label="Module · Tasks & Briefings"
        title="Tasks & Briefing"
        mode={mode}
        action={
          <Button variant="secondary" onClick={() => setRecapOpen((o) => !o)}>
            <Moon className="size-4 text-ember" /> Evening recap
          </Button>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
        <ScreenCard url={`tasks.ultron.local/${view}`} badge={<ModeBadge mode={mode} />}>
          {/* Natural-language Quick Add */}
          <form onSubmit={parseQuickAdd} className="mb-3 flex flex-col gap-2 sm:flex-row">
            <Input
              value={quickText}
              onChange={(e) => setQuickText(e.target.value)}
              placeholder="e.g. 'Remind me to send invoice Friday 5 PM, high priority'"
              className="h-10 flex-1 bg-white text-ink"
            />
            <Button type="submit" disabled={parsing || !quickText.trim()} className="h-10">
              {parsing ? <Loader2 className="animate-spin" /> : <Plus />} Smart add
            </Button>
          </form>

          {parsedDraft && (
            <Tile className="mb-4 space-y-2 border-ember/50 bg-[#FFF6EE]">
              <div className="hud-label flex items-center gap-1.5 text-ember">
                <Sparkles className="size-3.5" /> Parsed task — confirm to save
              </div>
              <Input
                value={parsedDraft.title}
                onChange={(e) => setParsedDraft({ ...parsedDraft, title: e.target.value })}
                className="h-9 bg-white text-ink"
              />
              <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
                <StepChip tone={parsedDraft.priority === 1 ? "orange" : "muted"}>
                  Priority {parsedDraft.priority === 1 ? "High" : parsedDraft.priority === 3 ? "Low" : "Medium"}
                </StepChip>
                {parsedDraft.dueAt && <StepChip tone="green">Due {fmtDay(parsedDraft.dueAt)} {fmtTime(parsedDraft.dueAt)}</StepChip>}
                {parsedDraft.repeatRule && <StepChip tone="orange">Repeat: {parsedDraft.repeatRule}</StepChip>}
                {parsedDraft.project && <StepChip tone="muted">#{parsedDraft.project}</StepChip>}
              </div>
              <div className="flex gap-2 pt-1">
                <Button size="sm" onClick={confirmSaveTask}>
                  <Check className="size-3.5" /> Save task
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setParsedDraft(null)}>
                  Cancel
                </Button>
              </div>
            </Tile>
          )}

          {/* View Filter Tabs */}
          <div className="mb-4 flex flex-wrap gap-1.5">
            {(["today", "upcoming", "overdue", "projects", "done"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={cn(
                  "rounded-full border px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider transition",
                  view === v ? "border-ink bg-ink text-white" : "border-line bg-white text-[#5B6785] hover:text-ink",
                )}
              >
                {v}
              </button>
            ))}
          </div>

          <motion.ul variants={stagger(0.03)} initial="hidden" animate="show" className="space-y-2">
            <AnimatePresence initial={false}>
              {filtered.map((t) => {
                const overdue = nowMs > 0 && !t.done && t.dueAt && new Date(t.dueAt).getTime() < nowMs;
                const sourceBase = t.source.split(":")[0];
                const sourceHref = sourceBase === "note" ? "/notes" : sourceBase === "meeting" ? "/meetings" : sourceBase === "call" ? "/calls" : null;
                return (
                  <motion.li
                    key={t.id}
                    layout
                    variants={pop}
                    exit={{ opacity: 0, x: 20 }}
                    className={cn("group flex items-center gap-3 rounded-2xl border border-line bg-white px-3 py-2.5", PRIORITY_STYLE[t.priority ?? 2])}
                  >
                    <button
                      onClick={() => void toggleDone(t)}
                      aria-label={t.done ? "Mark as open" : "Mark as done"}
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-md border-2 transition",
                        t.done ? "border-ok bg-ok text-white" : t.priority === 1 ? "border-ember hover:bg-ember/10" : "border-[#C7CEDF] hover:border-ember",
                      )}
                    >
                      {t.done && <span className="text-[11px] leading-none">✓</span>}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className={cn("flex items-center gap-1.5 text-sm font-medium text-ink", t.done && "text-[#9AA3B8] line-through")}>
                        <span className="truncate">{t.title}</span>
                        {t.repeatRule && <Repeat className="size-3 shrink-0 text-ember" />}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px]">
                        {t.dueAt && (
                          <span className={overdue ? "text-danger" : "text-[#5B6785]"}>
                            {isTodayIST(t.dueAt) ? `Today ${fmtTime(t.dueAt)}` : `${fmtDay(t.dueAt)} · ${fmtTime(t.dueAt)}`}
                            {overdue && " · overdue"}
                          </span>
                        )}
                        {t.project && <span className="text-volt">#{t.project}</span>}
                      </div>
                    </div>
                    {sourceHref ? (
                      <Link href={sourceHref} className="rounded-full bg-paper px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-volt hover:underline">
                        {sourceBase}
                      </Link>
                    ) : (
                      <span className="rounded-full bg-paper px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#5B6785]">
                        {sourceBase}
                      </span>
                    )}
                    {!t.done && (
                      <button
                        type="button"
                        onClick={() => void blockTimeForTask(t)}
                        title="Block time on Google Calendar"
                        className="text-[#5B6785] opacity-0 transition hover:text-ember group-hover:opacity-100 max-md:opacity-100"
                      >
                        <CalendarPlus className="size-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => void removeTask(t.id)}
                      aria-label="Delete task"
                      className="text-[#9AA3B8] opacity-0 transition hover:text-danger group-hover:opacity-100 max-md:opacity-100"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </motion.li>
                );
              })}
            </AnimatePresence>
            {filtered.length === 0 && <li className="py-8 text-center text-sm text-[#5B6785]">Nothing in {view}. 🎉</li>}
          </motion.ul>
        </ScreenCard>

        <div className="space-y-6">
          <GlassPanel label="Daily briefing" title="Aaj ka briefing" className="h-fit">
            <p className="text-sm text-mist">Calendar + channel stats + calls + watchlist + tasks + weather, turned into a crisp spoken summary.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={generateBriefing} disabled={loadingBriefing}>
                {loadingBriefing ? <Loader2 className="animate-spin" /> : <Radio />} Generate briefing
              </Button>
              <Button variant="secondary" disabled={!lines || speaking} onClick={playBriefing}>
                {speaking ? <Loader2 className="animate-spin" /> : <Volume2 />} Play
              </Button>
            </div>
            <AnimatePresence>
              {lines && (
                <motion.ol variants={stagger(0.08)} initial="hidden" animate="show" className="mt-4 space-y-2">
                  {lines.map((l, i) => (
                    <motion.li key={i} variants={pop} className="rounded-2xl border border-white/10 bg-white/5 px-3.5 py-2.5 font-heading text-[14px] leading-snug text-white">
                      <Highlight text={l} />
                    </motion.li>
                  ))}
                </motion.ol>
              )}
            </AnimatePresence>
          </GlassPanel>

          {recapOpen && (
            <GlassPanel label="Evening Journal" title="3-Question Recap" className="space-y-3">
              <label className="block">
                <span className="hud-label text-ember">1. What was your win today?</span>
                <Textarea value={win} onChange={(e) => setWin(e.target.value)} className="mt-1 text-white" />
              </label>
              <label className="block">
                <span className="hud-label text-ion">2. What drained your energy?</span>
                <Textarea value={drained} onChange={(e) => setDrained(e.target.value)} className="mt-1 text-white" />
              </label>
              <label className="block">
                <span className="hud-label text-ok">3. Top priority for tomorrow?</span>
                <Input value={topPriority} onChange={(e) => setTopPriority(e.target.value)} placeholder="Also creates tomorrow's #1 task" className="mt-1 text-white" />
              </label>
              <Button onClick={saveRecap} disabled={savingRecap} className="w-full">
                {savingRecap ? <Loader2 className="animate-spin" /> : <Check />} Save journal & task
              </Button>
            </GlassPanel>
          )}
        </div>
      </div>
    </div>
  );
}
