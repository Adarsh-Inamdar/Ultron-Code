// Deterministic demo seeds for the client store. Dates are anchored to the
// current IST day so the server render and the client hydration agree.
import type { ApprovalRequest, MemoryItem, TaskItem, WatchItem } from "./types";
import { ymdIST } from "./time";

const todayAt = (hh: number, mm = 0, dayOffset = 0) => {
  const ymd = ymdIST(new Date(Date.now() + dayOffset * 86400000));
  return new Date(`${ymd}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00+05:30`).toISOString();
};

export const seedMemories = (): MemoryItem[] => [
  { id: "m1", key: "Naam", value: "Boss (edit me)", createdAt: todayAt(9, 0, -30) },
  { id: "m2", key: "Channel", value: "Beyond The Unknown", createdAt: todayAt(9, 0, -30) },
  { id: "m3", key: "Niche", value: "Space mysteries, unexplained science, ancient tech", createdAt: todayAt(9, 0, -28) },
  { id: "m4", key: "Upload days", value: "Tuesday & Saturday, 7:00 PM IST", createdAt: todayAt(9, 0, -25) },
  { id: "m5", key: "Likes", value: "Short punchy replies, Hinglish, no fluff", createdAt: todayAt(9, 0, -20) },
  { id: "m6", key: "Voice", value: "Calm, confident, slightly cinematic", createdAt: todayAt(9, 0, -18) },
];

export const seedTasks = (): TaskItem[] => [
  { id: "t1", title: "Finalize thumbnail for 'The Wow! Signal'", dueAt: todayAt(17, 0), done: false, source: "chat" },
  { id: "t2", title: "Send media kit to NovaTech brand team", dueAt: todayAt(20, 0), done: false, source: "meeting" },
  { id: "t3", title: "Record voiceover — Voyager Golden Record", dueAt: todayAt(11, 0, 1), done: false, source: "manual" },
  { id: "t4", title: "Reply to collab email from SkyLabs", done: true, source: "manual" },
];

export const seedWatchlist = (): WatchItem[] => [
  { id: "w1", ticker: "RELIANCE", exchange: "NSE" },
  { id: "w2", ticker: "TCS", exchange: "NSE" },
  { id: "w3", ticker: "INFY", exchange: "NSE" },
  { id: "w4", ticker: "NVDA", exchange: "NASDAQ" },
  { id: "w5", ticker: "AAPL", exchange: "NASDAQ" },
];

export const seedApprovals = (): ApprovalRequest[] => [
  {
    id: "a1",
    tool: "schedule_upload",
    title: "Schedule upload",
    summary: "“The Wow! Signal: 72 Seconds Nobody Can Explain” → public at 7:00 PM IST today",
    payload: { title: "The Wow! Signal: 72 Seconds Nobody Can Explain", publishAt: todayAt(19, 0), privacy: "public" },
    status: "pending",
    createdAt: todayAt(10, 12),
  },
  {
    id: "a2",
    tool: "post_comment_reply",
    title: "Post comment reply",
    summary: "Reply to @cosmic_kiran: “Bilkul! Part 2 Saturday ko aa raha hai 🚀”",
    payload: { commentId: "c1", text: "Bilkul! Part 2 Saturday ko aa raha hai 🚀" },
    status: "pending",
    createdAt: todayAt(11, 40),
  },
];
