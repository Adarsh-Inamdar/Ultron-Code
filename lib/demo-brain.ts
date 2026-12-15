// DEMO MODE brain: canned Hinglish replies so the Core feels alive before
// GEMINI_API_KEY is added. Phase 2 replaces this with Gemini + tools.

export interface DemoContext {
  nextMeeting?: { title: string; time: string };
  subscribers: number;
  views28: number;
  scheduledVideo?: { title: string; time: string };
  missedCalls: number;
  topMove?: { ticker: string; pct: number };
  pendingApprovals: number;
  openTasks: number;
}

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

const has = (t: string, ...words: string[]) => words.some((w) => t.includes(w));

export function demoReply(input: string, c: DemoContext): string {
  const t = input.toLowerCase();
  const move = c.topMove ? `${c.topMove.ticker} ${c.topMove.pct >= 0 ? "+" : ""}${c.topMove.pct.toFixed(1)}%` : "watchlist flat";

  if (has(t, "brief", "aaj", "today", "summary")) {
    return [
      `${greeting()} Boss. Aaj ka briefing:`,
      c.nextMeeting ? `Next meeting ${c.nextMeeting.title} at ${c.nextMeeting.time}.` : `Aaj koi meeting nahi bachi.`,
      c.scheduledVideo ? `Video scheduled hai — ${c.scheduledVideo.title}, ${c.scheduledVideo.time} pe live.` : "",
      `Channel pe last 28 days mein ${Math.round(c.views28 / 1000)}K views.`,
      `${c.missedCalls} missed calls, ${c.openTasks} open tasks, aur ${c.pendingApprovals} approvals pending.`,
      `Watchlist mein top move: ${move}.`,
    ]
      .filter(Boolean)
      .join(" ");
  }
  if (has(t, "analytic", "channel", "views", "subscriber", "youtube")) {
    return `Beyond The Unknown abhi ${(c.subscribers / 1000).toFixed(1)}K subscribers pe hai. Last 28 days: ${Math.round(c.views28 / 1000)}K views. Wow! Signal wala topic sabse strong perform kar raha hai — uspe Part 2 banana smart move hoga.`;
  }
  if (has(t, "meeting", "calendar", "call")) {
    return c.nextMeeting
      ? `Next meeting: ${c.nextMeeting.title}, ${c.nextMeeting.time} pe. Main note-taker bhej sakta hoon — bas approve karna hoga.`
      : `Aaj ke liye calendar clear hai. Kal ka schedule dikhaun?`;
  }
  if (has(t, "stock", "watchlist", "market", "share")) {
    return `Watchlist update: top move ${move}. Detailed research note Stocks tab mein hai. Yaad rahe — research only, financial advice nahi.`;
  }
  if (has(t, "idea", "video")) {
    return `Teen ideas: 1, The Signal From Proxima — real ya noise? 2, 5 Objects NASA Can't Explain. 3, What If Voyager Hit Something? Pehla wala tumhare top video jaisa hai, CTR strong rahega.`;
  }
  if (has(t, "hello", "hi", "hey", "namaste")) {
    return `Namaste Boss. Ultron online hai — demo mode mein. Briefing, analytics, meetings ya watchlist — kya chahiye?`;
  }
  return `Samajh gaya. Abhi main demo mode mein hoon, toh real answer ke liye Gemini key add karni hogi. Tab tak try karo: "Aaj ka briefing" ya "Channel analytics".`;
}
