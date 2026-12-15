import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/ultron/PageLoading";
import { TasksView } from "@/components/views/TasksView";
import { summarize } from "@/lib/indicators";
import { getCalendar } from "@/lib/integrations/calendar";
import { getCalls } from "@/lib/integrations/calls";
import { isGeminiConfigured } from "@/lib/integrations/gemini";
import { getMarket } from "@/lib/integrations/market";
import { listTasks, listWatchlist } from "@/lib/integrations/memory";
import { getYouTube } from "@/lib/integrations/youtube";
import { fmtTime, isTodayIST } from "@/lib/time";

export default function TasksPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <TasksContent />
    </Suspense>
  );
}

async function TasksContent() {
  await connection();
  const now = new Date();
  const [cal, ytAdapter, calls, watchlist, tasks] = await Promise.all([
    getCalendar(),
    getYouTube(),
    getCalls().getCallLog(),
    listWatchlist(),
    listTasks(),
  ]);
  const [events, yt, moves] = await Promise.all([
    cal.listEvents({ from: now, to: new Date(now.getTime() + 86400000) }),
    ytAdapter.getOverview(),
    Promise.all(
      watchlist.slice(0, 5).map(async (w) => {
        try {
          return { ticker: w.ticker, pct: summarize((await getMarket().getSnapshot(w.ticker, w.exchange)).candles).changePct };
        } catch {
          return { ticker: w.ticker, pct: 0 };
        }
      }),
    ),
  ]);
  const last28 = yt.daily.slice(-28);
  const scheduled = yt.videos.find((v) => v.status === "scheduled");

  return (
    <TasksView
      initialTasks={tasks}
      mode={isGeminiConfigured() ? "live" : "demo"}
      briefing={{
        events: events.filter((e) => isTodayIST(e.start)).map((e) => ({ title: e.title, time: fmtTime(e.start) })),
        views28: last28.reduce((a, d) => a + d.views, 0),
        subsGained28: last28.reduce((a, d) => a + d.subscribersGained, 0),
        scheduledVideo: scheduled ? { title: scheduled.title, time: fmtTime(scheduled.publishedAt) } : undefined,
        missedCalls: calls.filter((c) => c.missed).length,
        brandCalls: calls.filter((c) => c.intent === "Brand deal").length,
        moves,
      }}
    />
  );
}
