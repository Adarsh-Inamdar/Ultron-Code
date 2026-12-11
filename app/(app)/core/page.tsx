import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/ultron/PageLoading";
import { CoreView } from "@/components/views/CoreView";
import { summarize } from "@/lib/indicators";
import { getCalendar } from "@/lib/integrations/calendar";
import { getCalls } from "@/lib/integrations/calls";
import { isGeminiConfigured } from "@/lib/integrations/gemini";
import { inboxSummary } from "@/lib/integrations/gmail";
import { getMarket } from "@/lib/integrations/market";
import { getServerSetting, listWatchlist } from "@/lib/integrations/memory";
import { listNotes, searchNotes } from "@/lib/integrations/notes";
import { getYouTube } from "@/lib/integrations/youtube";
import { fmtTime, ymdIST } from "@/lib/time";

export default function CorePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <CoreContent />
    </Suspense>
  );
}

async function CoreContent() {
  await connection();
  const now = new Date();

  const [cal, ytAdapter, watchlist, calls, inbox, briefings, playedYmd] = await Promise.all([
    getCalendar(),
    getYouTube(),
    listWatchlist(),
    getCalls().getCallLog(),
    inboxSummary({ max: 3 }),
    listNotes({ kind: "briefing", limit: 3 }),
    getServerSetting<string | null>("briefingPlayedYmd", null),
  ]);

  const [events, yt] = await Promise.all([
    cal.listEvents({ from: now, to: new Date(now.getTime() + 7 * 86400000) }),
    ytAdapter.getOverview(),
  ]);

  const moves = await Promise.all(
    watchlist.slice(0, 5).map(async (w) => {
      try {
        const snap = await getMarket().getSnapshot(w.ticker, w.exchange);
        return { ticker: w.ticker, pct: summarize(snap.candles).changePct };
      } catch {
        return { ticker: w.ticker, pct: 0 };
      }
    }),
  );
  const topMove = moves.sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))[0];

  const next = events.find((e) => new Date(e.start) > now);
  let preMeetingBrief: { title: string; time: string; attendees: string[]; relatedNoteTitle?: string } | undefined;
  if (next && new Date(next.start).getTime() - now.getTime() <= 15 * 60_000) {
    const related = await searchNotes({ query: next.title.split(/\s+/)[0], limit: 1 });
    preMeetingBrief = {
      title: next.title,
      time: fmtTime(next.start),
      attendees: next.attendees.filter((a) => a !== "you"),
      relatedNoteTitle: related[0]?.title,
    };
  }

  const scheduled = yt.videos.find((v) => v.status === "scheduled");
  const views28 = yt.daily.slice(-28).reduce((a, d) => a + d.views, 0);
  const todayYmd = ymdIST(now);
  const todayBriefNote = briefings.find((b) => b.sourceRef === `briefing:${todayYmd}`);

  return (
    <CoreView
      today={{
        mode: isGeminiConfigured() ? "live" : "demo",
        nextMeeting: next ? { title: next.title, time: fmtTime(next.start), start: next.start, attendees: next.attendees } : undefined,
        preMeetingBrief,
        scheduledVideo: scheduled ? { title: scheduled.title, time: fmtTime(scheduled.publishedAt) } : undefined,
        missedCalls: calls.filter((c) => c.missed).length,
        topMove,
        subscribers: yt.channel.subscribers,
        views28,
        inboxUnread: inbox.unreadCount,
        inboxTopSubject: inbox.threads[0]?.subject,
        todayBriefing: todayBriefNote
          ? { id: todayBriefNote.id, text: todayBriefNote.body, played: playedYmd === todayYmd }
          : null,
      }}
    />
  );
}
