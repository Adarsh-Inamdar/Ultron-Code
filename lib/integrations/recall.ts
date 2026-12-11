import "server-only";
import { listMemories } from "@/lib/integrations/memory";
import { mockMeetingNotes } from "@/lib/integrations/mocks/calendar";
import { getSupabaseAdmin } from "@/lib/supabase";
import type { IntegrationMode, MeetingSession } from "@/lib/types";

const g = globalThis as unknown as { __ultronMeetings?: MeetingSession[] };
const localMeetings = () => (g.__ultronMeetings ??= []);

export function isRecallConfigured(): boolean {
  return Boolean(process.env.RECALL_API_KEY?.trim());
}

function recallBaseUrl(): string {
  const region = process.env.RECALL_REGION?.trim() || "us-west-2";
  return `https://${region}.recall.ai/api/v1`;
}

export async function getBotDisplayName(): Promise<string> {
  try {
    const memories = await listMemories();
    const nameChip = memories.find((m) => /^(name|naam|owner)$/i.test(m.key));
    const owner = nameChip?.value.split("(")[0].trim();
    if (owner && owner.length > 0 && owner.length < 30) {
      return `${owner}'s AI notes (Ultron)`;
    }
  } catch {
    /* fallback */
  }
  return "Ultron (AI notes)";
}

export async function listMeetingSessions(): Promise<MeetingSession[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return localMeetings();
  const { data } = await sb.from("meetings").select("*").order("created_at", { ascending: false }).limit(30);
  return (data ?? []).map((r) => ({
    id: r.id,
    eventId: r.event_id,
    botId: r.bot_id,
    status: r.status,
    transcript: r.transcript,
    summary: r.summary,
    decisions: Array.isArray(r.decisions) ? r.decisions : [],
    actionItems: Array.isArray(r.action_items) ? r.action_items : [],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function createMeetingBot(params: {
  eventId: string;
  meetUrl: string;
  title?: string;
}): Promise<{ mode: IntegrationMode; session: MeetingSession }> {
  const botName = await getBotDisplayName();
  const apiKey = process.env.RECALL_API_KEY?.trim();

  if (!apiKey) {
    const notes = mockMeetingNotes(params.title || "Meeting");
    const session: MeetingSession = {
      id: crypto.randomUUID(),
      eventId: params.eventId,
      botId: `demo-bot-${Date.now()}`,
      status: "joining",
      transcript: `Demo transcript for ${params.title || params.meetUrl}. Attendees discussed timeline, deliverables, and next steps.`,
      summary: notes.summary,
      decisions: notes.decisions,
      actionItems: notes.actionItems,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    localMeetings().unshift(session);
    return { mode: "demo", session };
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const res = await fetch(`${recallBaseUrl()}/bot/`, {
    method: "POST",
    headers: {
      Authorization: `Token ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      meeting_url: params.meetUrl,
      bot_name: botName,
      transcription_options: { provider: "default" },
      automatic_leave: {
        waiting_room_timeout: 600,
        noone_joined_timeout: 600,
        everyone_left_timeout: { timeout: 120 }, // auto-leave when alone for 2 minutes
        max_duration: 5400, // 90 minutes max for cost control
      },
      ...(appUrl && appUrl.startsWith("https://")
        ? { webhook_url: `${appUrl}/api/webhooks/recall` }
        : {}),
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(text || `Recall.ai error (${res.status})`);
  }

  const bot = (await res.json()) as { id: string };
  const session: MeetingSession = {
    id: crypto.randomUUID(),
    eventId: params.eventId,
    botId: bot.id,
    status: "joining",
    decisions: [],
    actionItems: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const sb = getSupabaseAdmin();
  if (sb) {
    const { data } = await sb
      .from("meetings")
      .insert({
        event_id: params.eventId,
        bot_id: bot.id,
        status: "joining",
        decisions: [],
        action_items: [],
      })
      .select("*")
      .single();
    if (data) session.id = data.id;
  } else {
    localMeetings().unshift(session);
  }

  return { mode: "live", session };
}

export async function getMeetingBotStatus(botId: string): Promise<MeetingSession | null> {
  const sb = getSupabaseAdmin();
  let current: MeetingSession | null = null;
  if (sb) {
    const { data } = await sb.from("meetings").select("*").eq("bot_id", botId).maybeSingle();
    if (data) {
      current = {
        id: data.id,
        eventId: data.event_id,
        botId: data.bot_id,
        status: data.status,
        transcript: data.transcript,
        summary: data.summary,
        decisions: Array.isArray(data.decisions) ? data.decisions : [],
        actionItems: Array.isArray(data.action_items) ? data.action_items : [],
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      };
    }
  } else {
    current = localMeetings().find((m) => m.botId === botId) ?? null;
  }

  const apiKey = process.env.RECALL_API_KEY?.trim();
  if (!apiKey || botId.startsWith("demo-")) {
    return current;
  }

  try {
    const res = await fetch(`${recallBaseUrl()}/bot/${encodeURIComponent(botId)}/`, {
      headers: { Authorization: `Token ${apiKey}` },
    });
    if (!res.ok) return current;
    const bot = (await res.json()) as { status_changes?: { code: string }[] };
    const latest = bot.status_changes?.[bot.status_changes.length - 1]?.code ?? "";
    let mapped: MeetingSession["status"] = current?.status ?? "joining";
    if (latest === "in_call_recording" || latest === "in_call_not_recording") mapped = "in_call";
    else if (latest === "done" || latest === "call_ended") mapped = "done";
    else if (latest === "fatal") mapped = "error";

    if (current && mapped !== current.status) {
      current.status = mapped;
      current.updatedAt = new Date().toISOString();
      if (sb) {
        await sb.from("meetings").update({ status: mapped, updated_at: current.updatedAt }).eq("bot_id", botId);
      }
    }
  } catch {
    /* return cached */
  }
  return current;
}

export async function fetchRecallTranscript(botId: string): Promise<string | null> {
  const apiKey = process.env.RECALL_API_KEY?.trim();
  if (!apiKey) return null;
  const res = await fetch(`${recallBaseUrl()}/bot/${encodeURIComponent(botId)}/transcript/`, {
    headers: { Authorization: `Token ${apiKey}` },
  });
  if (!res.ok) return null;
  const segments = (await res.json()) as { speaker?: string; words?: { text: string }[] }[];
  return segments
    .map((s) => `${s.speaker || "Speaker"}: ${(s.words ?? []).map((w) => w.text).join(" ")}`)
    .join("\n")
    .trim();
}

export async function updateMeetingByBotId(
  botId: string,
  patch: Partial<Pick<MeetingSession, "status" | "transcript" | "summary" | "decisions" | "actionItems">>,
): Promise<MeetingSession | null> {
  const sb = getSupabaseAdmin();
  const now = new Date().toISOString();
  if (!sb) {
    const m = localMeetings().find((x) => x.botId === botId);
    if (!m) return null;
    Object.assign(m, patch, { updatedAt: now });
    return m;
  }
  const row: Record<string, unknown> = { updated_at: now };
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.transcript !== undefined) row.transcript = patch.transcript;
  if (patch.summary !== undefined) row.summary = patch.summary;
  if (patch.decisions !== undefined) row.decisions = patch.decisions;
  if (patch.actionItems !== undefined) row.action_items = patch.actionItems;
  const { data } = await sb.from("meetings").update(row).eq("bot_id", botId).select("*").maybeSingle();
  if (!data) return null;
  return {
    id: data.id,
    eventId: data.event_id,
    botId: data.bot_id,
    status: data.status,
    transcript: data.transcript,
    summary: data.summary,
    decisions: Array.isArray(data.decisions) ? data.decisions : [],
    actionItems: Array.isArray(data.action_items) ? data.action_items : [],
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  };
}
