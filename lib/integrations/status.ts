import "server-only";
import type { IntegrationMode } from "@/lib/types";

// Which env vars switch each integration from DEMO to LIVE.
export const SERVICES = {
  gemini: { label: "Gemini", env: ["GEMINI_API_KEY"], liveReady: true, phase: 2 },
  elevenlabs: { label: "ElevenLabs", env: ["ELEVENLABS_API_KEY", "ELEVENLABS_VOICE_ID"], liveReady: true, phase: 3 },
  google: { label: "Google (YouTube + Calendar + Gmail)", env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "AUTH_SECRET", "ALLOWED_EMAIL"], liveReady: true, phase: 4 },
  supabase: { label: "Supabase", env: ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"], liveReady: true, phase: 5 },
  recall: { label: "Recall.ai", env: ["RECALL_API_KEY"], liveReady: true, phase: 6 },
  calls: { label: "Calls (Vapi / ElevenLabs Agents)", env: ["VAPI_API_KEY"], liveReady: true, phase: 6 },
  market: { label: "Market data", env: ["MARKET_API_KEY"], liveReady: true, phase: 7 },
  telegram: { label: "Telegram bot", env: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_ALLOWED_CHAT_ID", "TELEGRAM_WEBHOOK_SECRET"], liveReady: true, phase: 8 },
  push: { label: "Web Push (VAPID)", env: ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"], liveReady: true, phase: 8 },
} as const;

export type ServiceId = keyof typeof SERVICES;

export function hasEnv(...keys: readonly string[]) {
  return keys.every((k) => (process.env[k] ?? "").trim().length > 0);
}

export function serviceMode(id: ServiceId): IntegrationMode {
  const s = SERVICES[id];
  if (id === "calls") {
    const provider = process.env.CALLS_PROVIDER?.trim().toLowerCase() || "vapi";
    if (provider === "elevenlabs") {
      return hasEnv("ELEVENLABS_API_KEY", "CALLS_WEBHOOK_SECRET") ? "live" : "demo";
    }
  }
  return s.liveReady && hasEnv(...s.env) ? "live" : "demo";
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
}

export function getGeminiEmbedModel(): string {
  return process.env.GEMINI_EMBED_MODEL?.trim() || "gemini-embedding-001";
}

export function getElevenLabsModel(): string {
  return process.env.ELEVENLABS_MODEL_ID?.trim() || "eleven_multilingual_v2";
}

export interface ServiceStatus {
  id: ServiceId;
  label: string;
  mode: IntegrationMode;
  keysPresent: boolean;
  missing: string[];
  phase: number;
}

export function allStatuses(): ServiceStatus[] {
  return (Object.keys(SERVICES) as ServiceId[]).map((id) => {
    const s = SERVICES[id];
    return {
      id,
      label: s.label,
      mode: serviceMode(id),
      keysPresent: hasEnv(...s.env),
      missing: s.env.filter((k) => !hasEnv(k)),
      phase: s.phase,
    };
  });
}
