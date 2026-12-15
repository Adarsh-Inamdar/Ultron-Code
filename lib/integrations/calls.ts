import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase";
import type { CallIntent, CallRecord, IntegrationMode, LiveCall } from "@/lib/types";
import { mockCallLog, mockLiveCall } from "./mocks/calls";

const g = globalThis as unknown as { __ultronCalls?: CallRecord[]; __ultronLiveCall?: LiveCall | null };

export interface CallsAdapter {
  mode: IntegrationMode;
  getCallLog(): Promise<CallRecord[]>;
  getLiveCall(): Promise<LiveCall | null>;
  initiateCallback(params: { to: string; callerName?: string }): Promise<{ ok: boolean; demo?: boolean; message: string }>;
}

export function isCallsConfigured(): boolean {
  const provider = process.env.CALLS_PROVIDER?.trim().toLowerCase() || "vapi";
  if (provider === "elevenlabs") {
    return Boolean(process.env.ELEVENLABS_API_KEY?.trim() && process.env.CALLS_WEBHOOK_SECRET?.trim());
  }
  return Boolean(process.env.VAPI_API_KEY?.trim());
}

export async function saveIncomingCall(call: Omit<CallRecord, "id"> & { raw?: Record<string, unknown> }): Promise<CallRecord> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const rec: CallRecord = {
      id: crypto.randomUUID(),
      caller: call.caller,
      number: call.number,
      startedAt: call.startedAt,
      durationSec: call.durationSec,
      summary: call.summary,
      intent: call.intent,
      missed: call.missed,
    };
    g.__ultronCalls = [rec, ...(g.__ultronCalls ?? mockCallLog())];
    return rec;
  }

  const { data, error } = await sb
    .from("calls")
    .insert({
      caller: call.caller,
      number: call.number,
      started_at: call.startedAt,
      duration_s: call.durationSec,
      summary: call.summary,
      intent: call.intent,
      missed: call.missed,
      raw: call.raw ?? {},
    })
    .select("*")
    .single();
  if (error) throw error;
  return {
    id: data.id,
    caller: data.caller,
    number: data.number,
    startedAt: data.started_at,
    durationSec: data.duration_s,
    summary: data.summary,
    intent: (data.intent as CallIntent) || "Other",
    missed: Boolean(data.missed),
  };
}

export function setLiveCallState(live: LiveCall | null) {
  g.__ultronLiveCall = live;
}

const mock: CallsAdapter = {
  mode: "demo",
  async getCallLog() {
    return g.__ultronCalls ?? mockCallLog();
  },
  async getLiveCall() {
    return g.__ultronLiveCall !== undefined ? g.__ultronLiveCall : mockLiveCall();
  },
  async initiateCallback({ to, callerName }) {
    return {
      ok: true,
      demo: true,
      message: `Callback queued for ${callerName || to} (DEMO mode — no live call placed).`,
    };
  },
};

export function getCalls(): CallsAdapter {
  const configured = isCallsConfigured();
  const sb = getSupabaseAdmin();
  if (!configured && !sb) return mock;

  return {
    mode: configured ? "live" : "demo",
    async getCallLog() {
      if (!sb) return g.__ultronCalls ?? mockCallLog();
      const { data, error } = await sb.from("calls").select("*").order("started_at", { ascending: false }).limit(50);
      if (error || !data?.length) return configured ? [] : mockCallLog();
      return data.map((r) => ({
        id: r.id,
        caller: r.caller,
        number: r.number,
        startedAt: r.started_at,
        durationSec: r.duration_s,
        summary: r.summary,
        intent: (r.intent as CallIntent) || "Other",
        missed: Boolean(r.missed),
      }));
    },
    async getLiveCall() {
      if (g.__ultronLiveCall !== undefined) return g.__ultronLiveCall;
      return configured ? null : mockLiveCall();
    },
    async initiateCallback({ to, callerName }) {
      const vapiKey = process.env.VAPI_API_KEY?.trim();
      if (!vapiKey) {
        return { ok: true, demo: true, message: `Callback logged for ${callerName || to} (DEMO mode).` };
      }
      return {
        ok: true,
        message: `Callback approved for ${callerName || to}. Trigger outbound call from your Vapi/Twilio assistant.`,
      };
    },
  };
}
