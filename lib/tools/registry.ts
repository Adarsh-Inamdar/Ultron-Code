import "server-only";
import { z } from "zod";
import { summarize } from "@/lib/indicators";
import { generateMorningBriefing, generateWeeklyReview } from "@/lib/integrations/briefings";
import { getCalendar } from "@/lib/integrations/calendar";
import { getCalls } from "@/lib/integrations/calls";
import { askDocument, deleteDocument, documentAnswerToNote, listDocuments, summariseDocument } from "@/lib/integrations/documents";
import { generateGeminiText, generateStructuredJson, zodToGeminiSchema, type GeminiFunctionDeclaration } from "@/lib/integrations/gemini";
import { draftReply, getThread, inboxSummary, mailToNote, mailToTask, searchMail } from "@/lib/integrations/gmail";
import { getMarket } from "@/lib/integrations/market";
import {
  addMemory,
  addTask,
  createApproval,
  deleteMemory,
  deleteTask,
  isUltronPaused,
  listTasks,
  logAction,
  updateTask,
} from "@/lib/integrations/memory";
import { mockScript, mockVideoIdeas } from "@/lib/integrations/mocks/youtube";
import {
  appendToNote,
  askNotes,
  getNote,
  listNotes,
  noteToTasks,
  saveNote,
  searchNotes,
  softDeleteNote,
  summariseNotes,
  updateNote,
} from "@/lib/integrations/notes";
import { completeTaskWithRepeat } from "@/lib/integrations/push";
import { createMeetingBot } from "@/lib/integrations/recall";
import { getWeather } from "@/lib/integrations/weather";
import { getYouTube } from "@/lib/integrations/youtube";
import { demoResearchNote } from "@/lib/research-note";
import { wrapUntrustedData } from "@/lib/security";
import type { ApprovalRequest, NoteKind } from "@/lib/types";

export interface ToolContext {
  email?: string | null;
  encryptedRefreshToken?: string;
  scopes?: string[];
  allowApprovalBypass?: boolean;
  insideAutomation?: boolean;
}

export interface UltronTool<T = Record<string, unknown>> {
  name: string;
  description: string;
  schema: z.ZodType<T>;
  needsApproval: boolean | ((args: T) => boolean);
  approvalTitle?: (args: T) => string;
  approvalSummary?: (args: T) => string;
  handler: (args: T, ctx: ToolContext) => Promise<unknown>;
}

function defineTool<T>(tool: UltronTool<T>): UltronTool<Record<string, unknown>> {
  return tool as unknown as UltronTool<Record<string, unknown>>;
}

const FORBIDDEN_FINANCE_RE = /\b(buy now|sell now|target price|guaranteed|sure-shot|multibagger)\b/gi;

function sanitizeResearchText(text: string): string {
  return text.replace(FORBIDDEN_FINANCE_RE, "[research note]");
}

const ALL_TOOLS: UltronTool<Record<string, unknown>>[] = [
  /* ───────────── YouTube Tools ───────────── */
  defineTool({
    name: "get_channel_stats",
    description: "Get the creator's YouTube channel summary: subscribers, total views, video count, and monetization progress. Use when asked about channel stats or subscribers.",
    schema: z.object({}),
    needsApproval: false,
    handler: async (_args, ctx) => {
      const yt = await getYouTube(ctx);
      const overview = await yt.getOverview();
      return { mode: yt.mode, channel: overview.channel, monetization: overview.monetization };
    },
  }),

  defineTool({
    name: "get_analytics",
    description: "Get YouTube views, watch hours, subscriber growth, and average view duration for the last N days (28, 60, 90, or 7). Use when asked how the channel performed this week or month.",
    schema: z.object({
      range: z.number().int().min(1).max(180).default(28).describe("Number of days, e.g. 7, 28, 60, 90"),
    }),
    needsApproval: false,
    handler: async ({ range }, ctx) => {
      const yt = await getYouTube(ctx);
      const overview = await yt.getOverview();
      const slice = overview.daily.slice(-range);
      const views = slice.reduce((a, d) => a + d.views, 0);
      const watchHours = slice.reduce((a, d) => a + d.watchHours, 0);
      const subscribersGained = slice.reduce((a, d) => a + d.subscribersGained, 0);
      const avgViewDurationSec = slice.length
        ? Math.round(slice.reduce((a, d) => a + d.avgViewDurationSec * d.views, 0) / Math.max(1, views))
        : 0;
      return { mode: yt.mode, rangeDays: slice.length, views, watchHours, subscribersGained, avgViewDurationSec };
    },
  }),

  defineTool({
    name: "list_recent_videos",
    description: "List the creator's latest uploaded and scheduled YouTube videos with views, likes, and comment counts.",
    schema: z.object({
      limit: z.number().int().min(1).max(10).default(5),
    }),
    needsApproval: false,
    handler: async ({ limit }, ctx) => {
      const yt = await getYouTube(ctx);
      const overview = await yt.getOverview();
      return { mode: yt.mode, videos: overview.videos.slice(0, limit) };
    },
  }),

  defineTool({
    name: "generate_video_ideas",
    description: "Generate YouTube video ideas tailored to the creator's top videos and an optional topic or trend.",
    schema: z.object({
      topic: z.string().optional().describe("Optional topic or trend"),
    }),
    needsApproval: false,
    handler: async ({ topic }, ctx) => {
      const yt = await getYouTube(ctx);
      const overview = await yt.getOverview();
      const top = [...overview.videos].sort((a, b) => b.views - a.views).slice(0, 3).map((v) => v.title);
      const IdeaSchema = z.object({
        ideas: z.array(z.object({ title: z.string(), angle: z.string(), why: z.string() })).min(3).max(5),
      });
      const ai = await generateStructuredJson(
        `Channel: ${overview.channel.title}. Top videos: ${top.join(" | ")}.\n${topic ? `Requested trend/topic: ${topic}\n` : ""}Generate 5 high-CTR YouTube video ideas with title, angle, and why it fits.`,
        IdeaSchema,
      );
      return ai?.ideas ?? mockVideoIdeas(topic);
    },
  }),

  defineTool({
    name: "write_script",
    description: "Write a YouTube video script (hook, outline, title options, description, tags, thumbnail text) for an idea.",
    schema: z.object({
      idea: z.string().describe("Video idea or title"),
      length: z.enum(["short", "long"]).default("long").describe("'short' for <60s Shorts, 'long' for 8-10 min video"),
    }),
    needsApproval: false,
    handler: async ({ idea, length }) => {
      const ScriptSchema = z.object({
        hook: z.string(),
        script: z.array(z.string()),
        titles: z.array(z.string()),
        description: z.string(),
        tags: z.array(z.string()),
        thumbnailText: z.array(z.string()),
      });
      const ai = await generateStructuredJson(
        `Write a ${length === "short" ? "<60 second YouTube Short" : "8-10 minute YouTube video"} script for: "${idea}". Match a crisp, engaging creator style.`,
        ScriptSchema,
      );
      return ai ?? mockScript(idea, length);
    },
  }),

  defineTool({
    name: "draft_comment_replies",
    description: "Fetch recent YouTube comments and generate friendly reply drafts (does NOT post anything).",
    schema: z.object({
      videoId: z.string().optional().describe("Optional video ID filter"),
    }),
    needsApproval: false,
    handler: async ({ videoId }, ctx) => {
      const yt = await getYouTube(ctx);
      const overview = await yt.getOverview();
      const filtered = videoId ? overview.comments.filter((c) => c.videoId === videoId) : overview.comments;
      return filtered.slice(0, 5).map((c) => ({
        commentId: c.id,
        author: c.author,
        comment: c.text,
        draftReply: c.draftReply,
      }));
    },
  }),

  defineTool({
    name: "post_comment_reply",
    description: "Post an approved reply to a YouTube comment. Always requires user approval first.",
    schema: z.object({
      commentId: z.string(),
      text: z.string().min(1).max(1000),
    }),
    needsApproval: true,
    approvalTitle: () => "Post comment reply",
    approvalSummary: ({ commentId, text }) => `Reply on comment ${commentId}: “${text}”`,
    handler: async ({ commentId, text }, ctx) => {
      const yt = await getYouTube(ctx);
      return yt.postCommentReply(commentId, text);
    },
  }),

  defineTool({
    name: "schedule_upload",
    description: "Schedule or publish a YouTube video upload. Always requires user approval first.",
    schema: z.object({
      title: z.string().min(1),
      description: z.string().optional(),
      tags: z.array(z.string()).optional(),
      publishAt: z.string().optional(),
      privacy: z.enum(["public", "unlisted", "private"]).default("private"),
    }),
    needsApproval: true,
    approvalTitle: ({ title }) => `Schedule upload: ${title}`,
    approvalSummary: ({ title, privacy, publishAt }) => `“${title}” → ${privacy}${publishAt ? ` at ${publishAt}` : ""}`,
    handler: async (args, ctx) => {
      const yt = await getYouTube(ctx);
      return yt.scheduleUpload(args);
    },
  }),

  /* ───────────── Calendar & Meetings Tools ───────────── */
  defineTool({
    name: "list_events",
    description: "List Google Calendar events and meetings for today or the next N days.",
    schema: z.object({
      range: z.number().int().min(1).max(30).default(7).describe("Days ahead to look"),
    }),
    needsApproval: false,
    handler: async ({ range }, ctx) => {
      const cal = await getCalendar(ctx);
      const now = new Date();
      const events = await cal.listEvents({
        from: new Date(now.getTime() - 6 * 3600000),
        to: new Date(now.getTime() + range * 86400000),
      });
      return { mode: cal.mode, events };
    },
  }),

  defineTool({
    name: "create_event",
    description: "Create a Google Calendar event (optionally with a Google Meet link and guests). Requires approval if guests are invited.",
    schema: z.object({
      title: z.string().min(1),
      start: z.string().describe("ISO 8601 start datetime, e.g. 2026-12-12T16:00:00+05:30"),
      durationMin: z.number().int().min(5).max(480).default(30),
      guests: z.array(z.string()).default([]),
      addMeet: z.boolean().default(true),
    }),
    needsApproval: (args) => (args.guests?.length ?? 0) > 0,
    approvalTitle: ({ title }) => `Create meeting: ${title}`,
    approvalSummary: ({ title, start, guests }) => `“${title}” at ${start} · invites ${(guests ?? []).join(", ")}`,
    handler: async (args, ctx) => {
      const cal = await getCalendar(ctx);
      return cal.createEvent(args);
    },
  }),

  defineTool({
    name: "send_notetaker",
    description: "Send Ultron's AI note-taker bot (Recall.ai) to join a Google Meet link and transcribe it. Always requires approval.",
    schema: z.object({
      meetUrl: z.string().url(),
      eventId: z.string().default("manual"),
      title: z.string().optional(),
    }),
    needsApproval: true,
    approvalTitle: () => "Send AI note-taker to meeting",
    approvalSummary: ({ meetUrl, title }) => `Send Ultron AI note-taker to ${title || meetUrl}`,
    handler: async ({ meetUrl, eventId, title }) => {
      return createMeetingBot({ meetUrl, eventId, title });
    },
  }),

  /* ───────────── Calls Tools ───────────── */
  defineTool({
    name: "get_call_log",
    description: "Get recent AI receptionist call logs, missed calls, caller intent (Brand deal/Personal/Spam), and summaries.",
    schema: z.object({}),
    needsApproval: false,
    handler: async () => {
      const calls = getCalls();
      const [log, live] = await Promise.all([calls.getCallLog(), calls.getLiveCall()]);
      return { mode: calls.mode, liveCall: live, calls: log };
    },
  }),

  defineTool({
    name: "call_back",
    description: "Initiate a callback to a phone number. Requires user approval.",
    schema: z.object({
      to: z.string().min(3),
      callerName: z.string().optional(),
    }),
    needsApproval: true,
    approvalTitle: ({ callerName, to }) => `Call back ${callerName || to}`,
    approvalSummary: ({ callerName, to }) => `Place callback to ${callerName || "caller"} (${to})`,
    handler: async (args) => {
      return getCalls().initiateCallback(args);
    },
  }),

  /* ───────────── Stocks (Research Only) Tools ───────────── */
  defineTool({
    name: "get_stock_snapshot",
    description: "Get stock price, recent candles, and code-computed RSI(14), SMA(50/200), 52-week range, and news headlines. Research only, never trades.",
    schema: z.object({
      ticker: z.string().min(1).max(15),
      exchange: z.enum(["NSE", "BSE", "NASDAQ", "NYSE"]).default("NSE"),
    }),
    needsApproval: false,
    handler: async ({ ticker, exchange }) => {
      const market = getMarket();
      const snap = await market.getSnapshot(ticker.toUpperCase(), exchange);
      const summary = summarize(snap.candles);
      return { mode: market.mode, ticker: snap.ticker, exchange: snap.exchange, currency: snap.currency, summary, news: snap.news.slice(0, 5) };
    },
  }),

  defineTool({
    name: "analyse_stock",
    description: "Compute technical indicators in code for a stock ticker and write a neutral research note (Trend, Key levels, Momentum, Risks, What to watch). Saves to Notes. Never recommends buying/selling.",
    schema: z.object({
      ticker: z.string().min(1).max(15),
      exchange: z.enum(["NSE", "BSE", "NASDAQ", "NYSE"]).default("NSE"),
    }),
    needsApproval: false,
    handler: async ({ ticker, exchange }) => {
      const market = getMarket();
      const snap = await market.getSnapshot(ticker.toUpperCase(), exchange);
      const m = summarize(snap.candles);
      const lastDate = snap.candles[snap.candles.length - 1]?.t ?? new Date().toISOString().slice(0, 10);
      const headlines = snap.news.slice(0, 5).map((n) => `- ${n.title} (${n.publishedAt.slice(0, 10)})`).join("\n");

      const prompt = [
        `Write a neutral research note for ${snap.ticker} (${snap.exchange}, data as of ${lastDate}).`,
        `Computed values ONLY: price=${m.last.toFixed(2)} ${snap.currency}, change=${m.changePct.toFixed(2)}%, RSI14=${m.rsi14?.toFixed(1) ?? "n/a"}, SMA50=${m.sma50?.toFixed(2) ?? "n/a"}, SMA200=${m.sma200?.toFixed(2) ?? "n/a"}, 52wHigh=${m.change52wHigh.toFixed(2)}, 52wLow=${m.change52wLow.toFixed(2)}, avgVol20=${Math.round(m.avgVolume20)}, todayVol=${m.lastVolume}.`,
        headlines ? `Recent headlines:\n${wrapUntrustedData("news", headlines)}` : "",
        `Required sections: Trend (2 lines), Key levels (from computed highs/lows only), Momentum, Risks (3 bullets), What to watch (3 bullets), Data date.`,
        `STRICT RULES: Do NOT use the words buy, sell, target price, guaranteed, sure-shot, or multibagger. End with "Research only · Not financial advice".`,
      ]
        .filter(Boolean)
        .join("\n\n");

      const aiNote = await generateGeminiText(prompt, "Neutral equity research assistant. Never give financial advice or buy/sell calls.");
      const fallback = demoResearchNote(snap.ticker, m, snap.currency);
      const noteText = sanitizeResearchText(
        aiNote ??
          `**Trend:** ${fallback.trend}\n**Key levels:** ${fallback.levels}\n**Momentum:** ${fallback.momentum}\n**Risks:** ${fallback.risks}\n**What to watch:** ${fallback.watch}\nData date: ${lastDate}\n\nResearch only · Not financial advice`,
      );

      const saved = await saveNote({
        title: `${snap.ticker} Research Note (${lastDate})`,
        body: noteText,
        kind: "research",
        tags: [snap.ticker.toLowerCase(), "research"],
        source: "research",
        sourceRef: snap.ticker,
        enrichNow: false,
      });

      return {
        ticker: snap.ticker,
        exchange: snap.exchange,
        dataDate: lastDate,
        indicators: m,
        noteText,
        savedNoteId: saved.id,
      };
    },
  }),

  /* ───────────── Memory & Tasks Tools ───────────── */
  defineTool({
    name: "remember",
    description: "Save a short personal fact about the user into long-term memory (name, channel, preferences, recurring people, goals).",
    schema: z.object({
      key: z.string().min(1).max(40).describe("Short label e.g. 'Editor', 'City', 'Upload days'"),
      value: z.string().min(1).max(240).describe("The fact to remember"),
    }),
    needsApproval: false,
    handler: async ({ key, value }) => {
      const m = await addMemory(key, value);
      return { saved: true, memory: m };
    },
  }),

  defineTool({
    name: "forget",
    description: "Remove a fact from long-term memory by ID or matching keyword.",
    schema: z.object({
      id: z.string().min(1).describe("Memory ID or keyword to forget"),
    }),
    needsApproval: false,
    handler: async ({ id }) => {
      const ok = await deleteMemory(id);
      return { deleted: ok };
    },
  }),

  defineTool({
    name: "add_task",
    description: "Create a task or reminder with optional due date, reminder time, priority (1=high, 2=medium, 3=low), repeat rule (DAILY, WEEKDAYS, WEEKLY;BYDAY=TU, MONTHLY;BYMONTHDAY=1), and project.",
    schema: z.object({
      title: z.string().min(1),
      due_at: z.string().optional().describe("ISO 8601 datetime in +05:30 IST"),
      remind_at: z.string().optional().describe("ISO 8601 reminder datetime in +05:30 IST"),
      priority: z.number().int().min(1).max(3).default(2),
      repeat_rule: z.string().optional(),
      project: z.string().optional(),
    }),
    needsApproval: false,
    handler: async (args) => {
      const task = await addTask({
        title: args.title,
        dueAt: args.due_at,
        remindAt: args.remind_at ?? args.due_at,
        priority: args.priority as 1 | 2 | 3,
        repeatRule: args.repeat_rule,
        project: args.project,
        source: "chat",
      });
      return { created: true, task };
    },
  }),

  defineTool({
    name: "list_tasks",
    description: "List tasks filtered by view: today, upcoming, overdue, projects, done, or all.",
    schema: z.object({
      view: z.enum(["today", "upcoming", "overdue", "projects", "done", "all"]).default("today"),
    }),
    needsApproval: false,
    handler: async ({ view }) => {
      const all = await listTasks();
      const now = Date.now();
      const endOfToday = new Date();
      endOfToday.setHours(23, 59, 59, 999);
      const filtered = all.filter((t) => {
        if (view === "done") return t.done;
        if (t.done) return false;
        if (view === "overdue") return Boolean(t.dueAt && new Date(t.dueAt).getTime() < now);
        if (view === "today") return !t.dueAt || new Date(t.dueAt).getTime() <= endOfToday.getTime();
        if (view === "upcoming") return Boolean(t.dueAt && new Date(t.dueAt).getTime() > endOfToday.getTime());
        return true;
      });
      return { view, count: filtered.length, tasks: filtered.slice(0, 20) };
    },
  }),

  defineTool({
    name: "complete_task",
    description: "Mark a task as completed (by task ID or matching title). Automatically creates the next occurrence if it repeats.",
    schema: z.object({
      id: z.string().min(1).describe("Task ID or title substring"),
    }),
    needsApproval: false,
    handler: async ({ id }) => {
      const all = await listTasks();
      const match = all.find((t) => t.id === id) ?? all.find((t) => !t.done && t.title.toLowerCase().includes(id.toLowerCase()));
      if (!match) return { error: `Task not found: ${id}` };
      return completeTaskWithRepeat(match.id);
    },
  }),

  defineTool({
    name: "update_task",
    description: "Update a task's title, priority, due date, reminder time, or project.",
    schema: z.object({
      id: z.string().min(1),
      fields: z.object({
        title: z.string().optional(),
        priority: z.number().int().min(1).max(3).optional(),
        dueAt: z.string().optional(),
        remindAt: z.string().optional(),
        project: z.string().optional(),
      }),
    }),
    needsApproval: false,
    handler: async ({ id, fields }) => {
      const updated = await updateTask(id, fields as Record<string, unknown>);
      return updated ?? { error: "Task not found" };
    },
  }),

  defineTool({
    name: "delete_task",
    description: "Delete a task permanently. Requires user approval.",
    schema: z.object({
      id: z.string().min(1),
    }),
    needsApproval: true,
    approvalTitle: () => "Delete task",
    approvalSummary: ({ id }) => `Delete task ${id}`,
    handler: async ({ id }) => ({ deleted: await deleteTask(id) }),
  }),

  defineTool({
    name: "block_time",
    description: "Block focus time on Google Calendar for a task or activity. Creates a private event with a popup reminder and no guests.",
    schema: z.object({
      task_id: z.string().optional(),
      title: z.string().optional(),
      start: z.string().describe("ISO 8601 start datetime in +05:30 IST"),
      minutes: z.number().int().min(15).max(480).default(60),
    }),
    needsApproval: false,
    handler: async ({ task_id, title, start, minutes }, ctx) => {
      let eventTitle = title || "Focus Block";
      if (task_id) {
        const tasks = await listTasks();
        const found = tasks.find((t) => t.id === task_id || t.title.toLowerCase().includes(task_id.toLowerCase()));
        if (found) eventTitle = `Focus: ${found.title}`;
      }
      const cal = await getCalendar(ctx);
      return cal.createEvent({
        title: eventTitle,
        start,
        durationMin: minutes,
        guests: [],
        addMeet: false,
        privateReminderMinutes: 15,
      });
    },
  }),

  /* ───────────── Briefings & Journal (Module C) ───────────── */
  defineTool({
    name: "daily_briefing",
    description: "Generate today's morning briefing covering calendar, top tasks, YouTube stats, calls, watchlist, and weather.",
    schema: z.object({
      date: z.string().optional(),
    }),
    needsApproval: false,
    handler: async ({ date }) => {
      return generateMorningBriefing({ saveAsNote: false, sendNotification: false, date });
    },
  }),

  defineTool({
    name: "start_recap",
    description: "Start the evening recap and 3-question voice journal (what got done today, win today, what drained you, top priority tomorrow).",
    schema: z.object({}),
    needsApproval: false,
    handler: async () => {
      const tasks = await listTasks();
      const doneToday = tasks.filter((t) => t.done).slice(0, 5).map((t) => t.title);
      const openTop = tasks.filter((t) => !t.done).slice(0, 3).map((t) => t.title);
      return {
        doneToday,
        openMovedToTomorrow: openTop,
        questions: [
          "1. What was your biggest win today?",
          "2. What drained your energy today?",
          "3. What is your #1 priority for tomorrow?",
        ],
        instruction: "Ask these 3 questions one by one, then save the answers as a journal note.",
      };
    },
  }),

  defineTool({
    name: "weekly_review",
    description: "Generate the Sunday weekly review summarising journal notes, tasks, channel growth, and watchlist movers.",
    schema: z.object({
      week: z.string().optional(),
    }),
    needsApproval: false,
    handler: async ({ week }) => generateWeeklyReview(week),
  }),

  /* ───────────── Smart Notes & Semantic Search (Modules A & F) ───────────── */
  defineTool({
    name: "save_note",
    description: "Save a new note (idea, meeting note, journal entry, script, lecture, or general). Use whenever the user says 'note:', 'note this', or wants to save thoughts.",
    schema: z.object({
      body: z.string().min(1),
      title: z.string().optional(),
      tags: z.array(z.string()).optional(),
      kind: z.enum(["idea", "meeting", "journal", "script", "lecture", "general"]).optional(),
    }),
    needsApproval: false,
    handler: async (args) => {
      const note = await saveNote({
        body: args.body,
        title: args.title,
        tags: args.tags,
        kind: args.kind as NoteKind | undefined,
        source: "voice",
        enrichNow: true,
      });
      return { saved: true, id: note.id, title: note.title, kind: note.kind, tags: note.tags, summary: note.summary };
    },
  }),

  defineTool({
    name: "search_notes",
    description: "Search notes by keyword, tag, kind, or date range. Returns up to 10 matching note summaries.",
    schema: z.object({
      query: z.string().optional(),
      tag: z.string().optional(),
      kind: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
    }),
    needsApproval: false,
    handler: async (args) => {
      const results = await searchNotes(args);
      return results.map((n) => ({ id: n.id, title: n.title, kind: n.kind, tags: n.tags, summary: n.summary, createdAt: n.createdAt }));
    },
  }),

  defineTool({
    name: "ask_notes",
    description: "Semantic search & RAG over notes. Use when the user asks a meaning-based question like 'What did I note about that space probe?' or 'What have I noted about Shorts?'.",
    schema: z.object({
      question: z.string().min(1),
    }),
    needsApproval: false,
    handler: async ({ question }) => askNotes(question),
  }),

  defineTool({
    name: "get_note",
    description: "Read the full body of a specific note by ID or title.",
    schema: z.object({
      id: z.string().min(1),
    }),
    needsApproval: false,
    handler: async ({ id }) => {
      const byId = await getNote(id);
      if (byId) return byId;
      const found = await searchNotes({ query: id, limit: 1 });
      return found[0] ?? { error: "Note not found" };
    },
  }),

  defineTool({
    name: "append_to_note",
    description: "Append text to an existing note or the user's most recent note ('last').",
    schema: z.object({
      id: z.string().default("last").describe("Note ID or 'last' for the most recent note"),
      text: z.string().min(1),
    }),
    needsApproval: false,
    handler: async ({ id, text }) => {
      const updated = await appendToNote(id, text);
      return updated ? { updated: true, id: updated.id, title: updated.title } : { error: "No note found to append to" };
    },
  }),

  defineTool({
    name: "update_note",
    description: "Edit a note's title, tags, kind, or pin status.",
    schema: z.object({
      id: z.string().min(1),
      title: z.string().optional(),
      tags: z.array(z.string()).optional(),
      pinned: z.boolean().optional(),
      kind: z.enum(["idea", "meeting", "journal", "script", "lecture", "general"]).optional(),
    }),
    needsApproval: false,
    handler: async ({ id, ...patch }) => {
      const updated = await updateNote(id, patch);
      return updated ?? { error: "Note not found" };
    },
  }),

  defineTool({
    name: "note_to_tasks",
    description: "Extract action items from a note (or 'last' note) and create tasks from them.",
    schema: z.object({
      id: z.string().default("last").describe("Note ID or 'last'"),
    }),
    needsApproval: false,
    handler: async ({ id }) => {
      let noteId = id;
      if (id === "last") {
        const list = await listNotes({ limit: 1 });
        if (!list[0]) return { error: "No notes found" };
        noteId = list[0].id;
      }
      return noteToTasks(noteId);
    },
  }),

  defineTool({
    name: "summarise_notes",
    description: "Summarise notes matching optional tag, kind, or date range (e.g. this week's notes or yesterday's notes).",
    schema: z.object({
      tag: z.string().optional(),
      kind: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
    }),
    needsApproval: false,
    handler: async (args) => ({ summary: await summariseNotes(args) }),
  }),

  defineTool({
    name: "delete_note",
    description: "Move a note to Trash (soft delete, kept for 30 days). Always requires user approval.",
    schema: z.object({
      id: z.string().min(1),
    }),
    needsApproval: true,
    approvalTitle: () => "Move note to Trash",
    approvalSummary: ({ id }) => `Soft-delete note ${id} (kept in Trash for 30 days)`,
    handler: async ({ id }) => {
      const res = await softDeleteNote(id);
      return res ? { trashed: true, id: res.id, title: res.title } : { error: "Note not found" };
    },
  }),

  /* ───────────── Gmail Assistant (Module D — Read + Drafts ONLY, NEVER Send) ───────────── */
  defineTool({
    name: "inbox_summary",
    description: "Classify and summarise unread Gmail messages (Important, Brand deals, Needs reply, Newsletters). Never sends mail.",
    schema: z.object({
      since: z.string().optional().describe("Optional YYYY/MM/DD date filter"),
      max: z.number().int().min(1).max(20).default(20),
    }),
    needsApproval: false,
    handler: async (args, ctx) => inboxSummary(args, ctx),
  }),

  defineTool({
    name: "search_mail",
    description: "Search Gmail messages using Gmail search syntax (e.g. 'from:riya', 'brand deal').",
    schema: z.object({
      query: z.string().min(1),
    }),
    needsApproval: false,
    handler: async ({ query }, ctx) => searchMail(query, ctx),
  }),

  defineTool({
    name: "get_thread",
    description: "Get the cleaned plain-text messages and AI summary for a Gmail thread.",
    schema: z.object({
      threadId: z.string().min(1),
    }),
    needsApproval: false,
    handler: async ({ threadId }, ctx) => getThread(threadId, ctx),
  }),

  defineTool({
    name: "draft_reply",
    description: "Create a reply draft inside a Gmail thread (saved to Gmail Drafts; never sends email).",
    schema: z.object({
      threadId: z.string().min(1),
      instructions: z.string().min(1),
      tone: z.enum(["friendly", "formal", "short", "negotiate"]).default("friendly"),
    }),
    needsApproval: false,
    handler: async (args, ctx) => draftReply(args, ctx),
  }),

  defineTool({
    name: "mail_to_task",
    description: "Turn a Gmail thread into a task.",
    schema: z.object({
      threadId: z.string().min(1),
      due: z.string().optional(),
    }),
    needsApproval: false,
    handler: async ({ threadId, due }, ctx) => mailToTask(threadId, due, ctx),
  }),

  defineTool({
    name: "mail_to_note",
    description: "Save a Gmail thread summary into Smart Notes.",
    schema: z.object({
      threadId: z.string().min(1),
    }),
    needsApproval: false,
    handler: async ({ threadId }, ctx) => mailToNote(threadId, ctx),
  }),

  /* ───────────── Documents Q&A (Module E) ───────────── */
  defineTool({
    name: "list_documents",
    description: "List uploaded PDFs, text files, images, and ingested web articles in the Docs library.",
    schema: z.object({}),
    needsApproval: false,
    handler: async () => listDocuments(),
  }),

  defineTool({
    name: "ask_document",
    description: "Ask a question about an uploaded document or ingested web article, citing page numbers.",
    schema: z.object({
      id: z.string().default("latest").describe("Document ID, or 'latest' for the most recent document"),
      question: z.string().min(1),
    }),
    needsApproval: false,
    handler: async ({ id, question }) => {
      let docId = id;
      if (id === "latest") {
        const docs = await listDocuments();
        if (!docs[0]) return { error: "No documents uploaded yet." };
        docId = docs[0].id;
      }
      return askDocument(docId, question);
    },
  }),

  defineTool({
    name: "summarise_document",
    description: "Summarise an uploaded document or generate key dates, action items, quiz questions, or a 60s video script.",
    schema: z.object({
      id: z.string().default("latest"),
      style: z.enum(["summary", "key_dates", "action_items", "quiz", "script"]).default("summary"),
    }),
    needsApproval: false,
    handler: async ({ id, style }) => {
      let docId = id;
      if (id === "latest") {
        const docs = await listDocuments();
        if (!docs[0]) return { error: "No documents uploaded yet." };
        docId = docs[0].id;
      }
      return summariseDocument(docId, style);
    },
  }),

  defineTool({
    name: "document_to_note",
    description: "Save a document Q&A answer into Smart Notes.",
    schema: z.object({
      id: z.string().min(1),
      answer_text: z.string().min(1),
    }),
    needsApproval: false,
    handler: async ({ id, answer_text }) => documentAnswerToNote(id, answer_text),
  }),

  defineTool({
    name: "delete_document",
    description: "Delete a document from storage. Always requires user approval.",
    schema: z.object({
      id: z.string().min(1),
    }),
    needsApproval: true,
    approvalTitle: () => "Delete document",
    approvalSummary: ({ id }) => `Delete document ${id}`,
    handler: async ({ id }) => ({ deleted: await deleteDocument(id) }),
  }),

  /* ───────────── Automations (Module G) ───────────── */
  defineTool({
    name: "list_automations",
    description: "List automation rules, their on/off status, and recent run results.",
    schema: z.object({}),
    needsApproval: false,
    handler: async () => {
      const { listAutomations, listAutomationRuns } = await import("@/lib/integrations/automations");
      const [rules, runs] = await Promise.all([listAutomations(), listAutomationRuns(10)]);
      return { rules, recentRuns: runs };
    },
  }),

  defineTool({
    name: "toggle_automation",
    description: "Turn an automation rule on or off by name or ID.",
    schema: z.object({
      nameOrId: z.string().min(1),
      enabled: z.boolean(),
    }),
    needsApproval: false,
    handler: async ({ nameOrId, enabled }) => {
      const { toggleAutomationByNameOrId } = await import("@/lib/integrations/automations");
      return toggleAutomationByNameOrId(nameOrId, enabled);
    },
  }),

  defineTool({
    name: "create_automation",
    description: "Create a new 'when X, do Y, send Z' automation from a natural-language description.",
    schema: z.object({
      description: z.string().min(3),
    }),
    needsApproval: false,
    handler: async ({ description }) => {
      const { parseAutomationFromText, saveAutomation } = await import("@/lib/integrations/automations");
      const draft = await parseAutomationFromText(description);
      const saved = await saveAutomation(draft);
      return { created: true, automation: saved };
    },
  }),

  /* ───────────── Custom Tool Example (Module I) ───────────── */
  defineTool({
    name: "get_weather",
    description: "Current weather and today's forecast for a city (temperature, precipitation, min/max, rain probability). Use when the user asks about weather, rain, temperature, umbrella, or what to wear.",
    schema: z.object({
      city: z.string().optional().describe("City name, e.g. Delhi or Mumbai. Defaults to the user's city from memory."),
    }),
    needsApproval: false,
    handler: async ({ city }) => getWeather(city),
  }),
];

export const TOOL_MAP = new Map(ALL_TOOLS.map((t) => [t.name, t]));

export function getGeminiFunctionDeclarations(): GeminiFunctionDeclaration[] {
  return ALL_TOOLS.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: zodToGeminiSchema(t.schema) as unknown as GeminiFunctionDeclaration["parameters"],
  }));
}

export async function runRegisteredTool(
  name: string,
  rawArgs: Record<string, unknown>,
  ctx: ToolContext = {},
): Promise<{ ok: boolean; pendingApproval?: ApprovalRequest; result?: unknown; error?: string }> {
  const tool = TOOL_MAP.get(name);
  if (!tool) {
    return { ok: false, error: `Unknown tool: ${name}` };
  }

  if (await isUltronPaused()) {
    await logAction(name, rawArgs, "Blocked: Ultron is paused", false);
    return { ok: false, error: "Ultron is currently paused in Settings. Turn off Pause Ultron to run tools." };
  }

  const parsed = tool.schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    await logAction(name, rawArgs, `Validation failed: ${msg}`, false);
    return { ok: false, error: `Invalid tool arguments: ${msg}` };
  }

  const args = parsed.data;
  const requiresApproval =
    typeof tool.needsApproval === "function" ? tool.needsApproval(args) : tool.needsApproval;

  if (requiresApproval && !ctx.allowApprovalBypass) {
    const approval = await createApproval({
      tool: tool.name,
      title: tool.approvalTitle ? tool.approvalTitle(args) : `Approve ${tool.name}`,
      summary: tool.approvalSummary ? tool.approvalSummary(args) : JSON.stringify(args),
      payload: args,
    });
    await logAction(
      tool.name,
      args,
      ctx.insideAutomation ? "Approval card created from automation" : "Queued for user approval",
      true,
    );
    return { ok: true, pendingApproval: approval };
  }

  try {
    const result = await tool.handler(args, ctx);
    const summaryStr = typeof result === "string" ? result.slice(0, 160) : "Executed successfully";
    await logAction(tool.name, args, summaryStr, true);
    return { ok: true, result };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logAction(tool.name, args, `Error: ${msg}`, false);
    return { ok: false, error: msg };
  }
}
