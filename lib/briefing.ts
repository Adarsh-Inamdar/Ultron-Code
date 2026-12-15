// DEMO daily briefing composer. Phase 5 hands the same inputs to Gemini.
import type { TaskItem } from "./types";

export interface BriefingInput {
  events: { title: string; time: string }[];
  views28: number;
  subsGained28: number;
  scheduledVideo?: { title: string; time: string };
  missedCalls: number;
  brandCalls: number;
  moves: { ticker: string; pct: number }[];
}

export function composeBriefing(b: BriefingInput, tasks: TaskItem[]) {
  const open = tasks.filter((t) => !t.done);
  const lines: string[] = [];
  lines.push(`Good morning Boss. Yeh raha aaj ka briefing.`);
  lines.push(
    b.events.length
      ? `Calendar: ${b.events.length} meeting${b.events.length > 1 ? "s" : ""} — ${b.events.map((e) => `${e.title} at ${e.time}`).join(", ")}.`
      : `Calendar aaj clear hai.`,
  );
  lines.push(`Channel: last 28 days mein ${Math.round(b.views28 / 1000)}K views aur ${b.subsGained28.toLocaleString("en-IN")} naye subscribers.`);
  if (b.scheduledVideo) lines.push(`"${b.scheduledVideo.title}" ${b.scheduledVideo.time} pe publish hoga.`);
  lines.push(`Calls: ${b.missedCalls} missed, ${b.brandCalls} brand-deal calls — summaries Calls tab mein hain.`);
  if (b.moves.length) {
    const top = [...b.moves].sort((x, y) => Math.abs(y.pct) - Math.abs(x.pct)).slice(0, 2);
    lines.push(`Watchlist: ${top.map((m) => `${m.ticker} ${m.pct >= 0 ? "+" : ""}${m.pct.toFixed(1)}%`).join(", ")}. Research only, advice nahi.`);
  }
  lines.push(open.length ? `Tasks: ${open.length} open. Sabse pehle — ${open[0].title}.` : `Saare tasks done. Shabaash!`);
  return lines;
}
