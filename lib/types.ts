// Shared domain types. Mock and live adapters both return these shapes.

export type IntegrationMode = "live" | "demo" | "error";

export interface ChannelInfo {
  id: string;
  title: string;
  handle: string;
  avatarInitials: string;
  subscribers: number;
  videoCount: number;
  totalViews: number;
}

export interface DailyStat {
  date: string; // yyyy-MM-dd
  views: number;
  watchHours: number;
  subscribersGained: number;
  avgViewDurationSec: number;
}

export interface MonetizationStatus {
  subscribers: number;
  subscribersGoal: number;
  publicWatchHours12mo: number;
  watchHoursGoal: number;
}

export interface VideoItem {
  id: string;
  title: string;
  publishedAt: string; // ISO
  views: number;
  likes: number;
  comments: number;
  durationSec: number;
  thumbHue: number; // demo thumbnail tint
  status: "public" | "scheduled" | "private";
}

export interface CommentItem {
  id: string;
  videoId: string;
  videoTitle: string;
  author: string;
  text: string;
  publishedAt: string;
  likes: number;
  draftReply: string;
}

export interface YouTubeOverview {
  channel: ChannelInfo;
  daily: DailyStat[]; // last 180 days, oldest first
  monetization: MonetizationStatus;
  videos: VideoItem[];
  comments: CommentItem[];
}

export interface CalendarEvent {
  id: string;
  title: string;
  start: string; // ISO
  end: string; // ISO
  meetUrl?: string;
  attendees: string[];
  description?: string;
}

export type CallIntent = "Brand deal" | "Personal" | "Spam" | "Other";

export interface CallRecord {
  id: string;
  caller: string;
  number: string;
  startedAt: string;
  durationSec: number;
  summary: string;
  intent: CallIntent;
  missed: boolean;
}

export interface LiveCall {
  id: string;
  caller: string;
  number: string;
  startedAt: string;
  transcriptTail: string;
}

export interface Candle {
  t: string; // yyyy-MM-dd
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface NewsItem {
  title: string;
  source: string;
  publishedAt: string;
  url?: string;
}

export interface StockSnapshot {
  ticker: string;
  exchange: string;
  name: string;
  currency: string;
  candles: Candle[]; // oldest first, ~260 sessions
  news: NewsItem[];
}

export interface MemoryItem {
  id: string;
  key: string;
  value: string;
  createdAt: string;
}

export type TaskPriority = 1 | 2 | 3; // 1 high, 2 medium, 3 low

export interface TaskItem {
  id: string;
  title: string;
  notes?: string;
  priority?: TaskPriority;
  project?: string;
  dueAt?: string;
  remindAt?: string;
  repeatRule?: string; // DAILY | WEEKDAYS | WEEKLY;BYDAY=TU | MONTHLY;BYMONTHDAY=1
  remindedAt?: string;
  doneAt?: string;
  done: boolean;
  source: string; // "manual" | "meeting" | "chat" | "briefing" | "note:<id>" | "call:<id>" | "meeting:<id>"
}

export interface WatchItem {
  id: string;
  ticker: string;
  exchange: string;
}

export type ApprovalStatus = "pending" | "approved" | "cancelled";

export interface ApprovalRequest {
  id: string;
  tool: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status: ApprovalStatus;
  createdAt: string;
  decidedAt?: string;
}

export interface ActionLogEntry {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  result: string;
  ok: boolean;
  createdAt: string;
}

export type NoteKind = "idea" | "meeting" | "journal" | "script" | "lecture" | "general" | "research" | "briefing" | "review";
export type NoteSource = "manual" | "voice" | "meeting" | "telegram" | "document" | "research" | "briefing" | "review" | "journal";

export interface NoteItem {
  id: string;
  title: string;
  body: string;
  summary: string;
  kind: NoteKind;
  tags: string[];
  actionItems: string[];
  pinned: boolean;
  source: NoteSource;
  sourceRef?: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  similarity?: number;
}

export type MailCategory = "Important" | "Brand deals" | "Needs reply" | "Newsletters" | "Other";

export interface MailThreadSummary {
  threadId: string;
  subject: string;
  from: string;
  snippet: string;
  date: string;
  unread: boolean;
  category: MailCategory;
}

export interface MailMessage {
  id: string;
  from: string;
  to: string;
  date: string;
  body: string;
}

export interface MailThreadDetail {
  threadId: string;
  subject: string;
  messages: MailMessage[];
  aiSummary?: string;
}

export interface DocumentItem {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
  storagePath: string;
  pages?: number | null;
  geminiFileUri?: string | null;
  geminiFileExpiresAt?: string | null;
  textContent?: string | null;
  createdAt: string;
}

export interface MeetingSession {
  id: string;
  eventId: string;
  botId?: string | null;
  status: "joining" | "in_call" | "done" | "error";
  transcript?: string | null;
  summary?: string | null;
  decisions: string[];
  actionItems: string[];
  createdAt: string;
  updatedAt: string;
}

export type AutomationTrigger =
  | { type: "schedule"; cron: string; tz?: string }
  | { type: "event"; event: "meeting.done" | "call.received" | "note.saved" | "task.overdue"; filter?: { tag?: string } };

export type AutomationStep =
  | { tool: string; args?: Record<string, unknown> }
  | { prompt: string };

export interface AutomationOutput {
  note?: { kind?: NoteKind; tags?: string[]; title?: string; appendTitle?: string };
  push?: { title?: string; body?: string };
  telegram?: boolean;
  tasks?: boolean;
}

export interface AutomationItem {
  id: string;
  name: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  steps: AutomationStep[];
  output: AutomationOutput;
  consecutiveFailures: number;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
  createdAt: string;
}

export interface AutomationRun {
  id: string;
  automationId: string;
  startedAt: string;
  finishedAt?: string | null;
  ok: boolean;
  summary?: string | null;
  error?: string | null;
}
