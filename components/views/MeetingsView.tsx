"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Bot, CalendarPlus, Check, ExternalLink, ListPlus, Users, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { HudBar } from "@/components/ultron/HudBar";
import { PageHeader } from "@/components/ultron/PageHeader";
import { ScreenCard, Tile } from "@/components/ultron/ScreenCard";
import { ModeBadge, StepChip } from "@/components/ultron/StepChip";
import { toast } from "@/components/ultron/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { mockMeetingNotes } from "@/lib/integrations/mocks/calendar";
import { pop, stagger } from "@/lib/motion";
import { actions, useUltron } from "@/lib/store";
import { fmtDay, fmtRelative, fmtTime, isTodayIST, ymdIST } from "@/lib/time";
import type { CalendarEvent, IntegrationMode, MeetingSession } from "@/lib/types";
import { cn } from "@/lib/utils";

const BOT_NAME = "Ultron (AI note-taker)";

type BotStatus = "idle" | "confirm" | "joining" | "in_call" | "done" | "error";
const STEPS: BotStatus[] = ["joining", "in_call", "done"];
const STEP_LABEL: Record<BotStatus, string> = {
  idle: "",
  confirm: "",
  joining: "Joining",
  in_call: "In call · recording",
  done: "Done",
  error: "Error",
};

export function MeetingsView({ events, mode }: { events: CalendarEvent[]; mode: IntegrationMode }) {
  const today = events.filter((e) => isTodayIST(e.start));
  const upcoming = events.filter((e) => !isTodayIST(e.start));

  return (
    <div>
      <PageHeader label="Module · Meetings" title="Meetings" mode={mode} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <ScreenCard url="calendar.google.com" badge={<ModeBadge mode={mode} />}>
          <Group title="Today" events={today} empty="No more meetings today." />
          <div className="h-6" />
          <Group title="Upcoming" events={upcoming} empty="Nothing in the next two weeks." />
        </ScreenCard>
        <CreateMeeting />
      </div>
    </div>
  );
}

function Group({ title, events, empty }: { title: string; events: CalendarEvent[]; empty: string }) {
  return (
    <div>
      <div className="hud-label mb-3 text-[#5B6785]">{title}</div>
      {events.length === 0 && <p className="text-sm text-[#5B6785]">{empty}</p>}
      <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-3">
        {events.map((e) => (
          <EventCard key={e.id} e={e} />
        ))}
      </motion.div>
    </div>
  );
}

function EventCard({ e }: { e: CalendarEvent }) {
  const [status, setStatus] = useState<BotStatus>("idle");
  const [session, setSession] = useState<MeetingSession | null>(null);
  const [added, setAdded] = useState(false);
  const paused = useUltron((s) => s.settings.paused);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const fallbackNotes = mockMeetingNotes(e.title);
  const summary = session?.summary || fallbackNotes.summary;
  const decisions = session?.decisions?.length ? session.decisions : fallbackNotes.decisions;
  const actionItems = session?.actionItems?.length ? session.actionItems : fallbackNotes.actionItems;

  const approve = async () => {
    if (paused) return toast("Ultron is paused — tools are off", "error");
    if (!e.meetUrl) return;
    setStatus("joining");

    try {
      const res = await fetch("/api/meetings/bot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: e.id, meetUrl: e.meetUrl, title: e.title }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        toast(err.error || "Failed to send meeting bot", "error");
        setStatus("idle");
        return;
      }
      const data = (await res.json()) as { mode: IntegrationMode; session: MeetingSession };
      setSession(data.session);

      if (data.mode === "demo") {
        timers.current.push(window.setTimeout(() => setStatus("in_call"), 2000));
        timers.current.push(
          window.setTimeout(() => {
            setStatus("done");
            toast("Meeting notes ready (demo)");
          }, 5000),
        );
      } else {
        // Poll live Recall.ai bot status
        const botId = data.session.botId;
        const pollId = window.setInterval(async () => {
          if (!botId) return;
          const r = await fetch(`/api/meetings/bot?botId=${encodeURIComponent(botId)}`);
          if (!r.ok) return;
          const j = (await r.json()) as { session: MeetingSession | null };
          if (j.session) {
            setSession(j.session);
            setStatus(j.session.status);
            if (j.session.status === "done" || j.session.status === "error") {
              window.clearInterval(pollId);
              if (j.session.status === "done") toast("Meeting notes & summary ready");
            }
          }
        }, 5000);
        timers.current.push(pollId);
      }
    } catch {
      toast("Network error sending bot", "error");
      setStatus("idle");
    }
  };

  const addTasks = async () => {
    for (const title of actionItems) {
      await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", title, source: `meeting:${e.id}` }),
      });
      actions.addTask(title, undefined, "meeting");
    }
    setAdded(true);
    toast(`${actionItems.length} tasks added`);
  };

  const stepIdx = STEPS.indexOf(status);
  const others = e.attendees.filter((a) => a !== "you");

  return (
    <motion.div variants={pop}>
      <Tile>
        <div className="flex flex-wrap items-start gap-3">
          <div className="w-[78px] shrink-0 rounded-xl bg-ink px-1.5 py-2 text-center text-white">
            <div className="whitespace-nowrap font-heading text-[13px] font-bold leading-none">{fmtTime(e.start).replace(" ", " ")}</div>
            <div className="hud-label mt-1 text-[9px]! text-mist">{isTodayIST(e.start) ? fmtRelative(e.start) : fmtDay(e.start).split(",")[0]}</div>
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-heading font-bold text-ink">{e.title}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-[#5B6785]">
              <span>
                {fmtTime(e.start)} – {fmtTime(e.end)}
                {!isTodayIST(e.start) && ` · ${fmtDay(e.start)}`}
              </span>
              {others.length > 0 && (
                <span className="flex items-center gap-1">
                  <Users className="size-3" /> {others.length} guest{others.length > 1 ? "s" : ""}
                </span>
              )}
            </div>
          </div>
          {e.meetUrl && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" className="border-line" render={<a href={e.meetUrl} target="_blank" rel="noreferrer" />} nativeButton={false}>
                <ExternalLink /> Meet
              </Button>
              {status === "idle" && (
                <Button size="sm" onClick={() => setStatus("confirm")}>
                  <Bot /> Send Ultron
                </Button>
              )}
            </div>
          )}
        </div>

        <AnimatePresence>
          {status === "confirm" && (
            <motion.div variants={pop} initial="hidden" animate="show" exit={{ opacity: 0 }} className="mt-3 rounded-2xl border border-ember/40 bg-[#FFF6EE] p-3">
              <div className="hud-label text-ember">Approval needed</div>
              <p className="mt-1 text-sm text-ink">
                A bot named <b>“{BOT_NAME}”</b> will join <span className="font-mono text-xs">{e.meetUrl}</span>, record and transcribe. Everyone in the call will see it&apos;s an AI note-taker.
              </p>
              <div className="mt-2.5 flex gap-2">
                <Button size="sm" onClick={approve}>
                  <Check /> Approve
                </Button>
                <Button size="sm" variant="destructive" onClick={() => setStatus("idle")}>
                  <X /> Cancel
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {stepIdx >= 0 && (
          <div className="mt-3 rounded-2xl bg-paper p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-2 font-heading text-sm font-bold text-ink">
                <Bot className="size-4 text-ember" /> {BOT_NAME}
              </span>
              <StepChip tone={status === "done" ? "green" : "orange"}>{STEP_LABEL[status]}</StepChip>
            </div>
            <HudBar light value={(stepIdx + 1) / STEPS.length} segments={18} label={`Ultron · ${String(stepIdx + 1).padStart(2, "0")} / ${String(STEPS.length).padStart(2, "0")}`} />
          </div>
        )}

        <AnimatePresence>
          {status === "done" && (
            <motion.div variants={stagger(0.06)} initial="hidden" animate="show" className="mt-3 grid gap-3 md:grid-cols-3">
              <motion.div variants={pop} className="rounded-2xl border border-line p-3 md:col-span-3">
                <div className="hud-label mb-1 text-[#5B6785]">Summary</div>
                <p className="text-sm text-ink">{summary}</p>
              </motion.div>
              <motion.div variants={pop} className="rounded-2xl border border-line p-3">
                <div className="hud-label mb-1.5 text-[#5B6785]">Decisions</div>
                <ul className="space-y-1 text-sm text-ink">
                  {decisions.map((d) => (
                    <li key={d} className="flex gap-2">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-ok" />
                      {d}
                    </li>
                  ))}
                </ul>
              </motion.div>
              <motion.div variants={pop} className="rounded-2xl border border-line p-3 md:col-span-2">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="hud-label text-[#5B6785]">Action items</span>
                  <Button size="xs" onClick={addTasks} disabled={added}>
                    <ListPlus /> {added ? "Added" : "Add tasks"}
                  </Button>
                </div>
                <ul className="space-y-1 text-sm text-ink">
                  {actionItems.map((a) => (
                    <li key={a} className="flex gap-2">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-ember" />
                      {a}
                    </li>
                  ))}
                </ul>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </Tile>
    </motion.div>
  );
}

function CreateMeeting() {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(() => ymdIST(new Date()));
  const [time, setTime] = useState("17:00");
  const [duration, setDuration] = useState(30);
  const [guests, setGuests] = useState("");
  const paused = useUltron((s) => s.settings.paused);

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!title.trim()) return toast("Give the meeting a title", "error");
    if (paused) return toast("Ultron is paused — tools are off", "error");
    const start = new Date(`${date}T${time}:00+05:30`);
    const list = guests
      .split(",")
      .map((g) => g.trim())
      .filter(Boolean);

    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        start: start.toISOString(),
        durationMin: duration,
        guests: list,
        addMeet: true,
      }),
    });
    const j = (await res.json().catch(() => ({}))) as { pendingApproval?: unknown; error?: string };
    if (!res.ok) {
      toast(j.error || "Failed to create event", "error");
      return;
    }

    if (j.pendingApproval) {
      toast("Guests will get an invite — approval card added to the bell");
    } else {
      toast(`Event created · ${fmtTime(start)}`);
    }
    setTitle("");
    setGuests("");
  };

  return (
    <motion.form onSubmit={submit} variants={pop} initial="hidden" animate="show" className="glass h-fit space-y-3 p-5">
      <div className="flex items-center gap-2">
        <CalendarPlus className="size-5 text-ember" />
        <h3 className="font-heading text-lg font-bold text-white">Create meeting</h3>
      </div>
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className="h-10 text-white" />
      <div className="grid grid-cols-2 gap-2">
        <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10 text-white" aria-label="Date" />
        <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-10 text-white" aria-label="Start time (IST)" />
      </div>
      <div className="flex gap-1 rounded-xl border border-white/15 p-1">
        {[15, 30, 45, 60].map((d) => (
          <button type="button" key={d} onClick={() => setDuration(d)} className={cn("flex-1 rounded-lg py-1.5 font-mono text-[11px] font-bold", duration === d ? "bg-white text-ink" : "text-mist")}>
            {d}m
          </button>
        ))}
      </div>
      <Input value={guests} onChange={(e) => setGuests(e.target.value)} placeholder="Guests (emails, comma separated)" className="h-10 text-white" />
      <p className="text-xs text-mist">Adds a Google Meet link. Inviting guests sends emails, so Ultron asks first.</p>
      <Button type="submit" className="w-full" size="lg">
        Create
      </Button>
    </motion.form>
  );
}
