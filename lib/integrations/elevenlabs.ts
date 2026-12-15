import "server-only";
import { getElevenLabsModel } from "@/lib/integrations/status";

export function isElevenLabsConfigured(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY?.trim() && process.env.ELEVENLABS_VOICE_ID?.trim());
}

export function isElevenLabsApiKeyConfigured(): boolean {
  return Boolean(process.env.ELEVENLABS_API_KEY?.trim());
}

function extractElevenLabsError(raw: string, status: number, fallback: string): string {
  try {
    const parsed = JSON.parse(raw) as { detail?: { message?: string; status?: string } | string; message?: string };
    if (typeof parsed.detail === "string" && parsed.detail.trim()) return parsed.detail.trim();
    if (parsed.detail && typeof parsed.detail === "object" && parsed.detail.message) {
      return parsed.detail.message.trim();
    }
    if (parsed.message?.trim()) return parsed.message.trim();
  } catch {
    /* non-JSON body */
  }
  return raw.trim() || `${fallback} (${status})`;
}

export async function synthesizeSpeechStream(
  text: string,
  options?: { speed?: number },
): Promise<{ stream: ReadableStream<Uint8Array>; contentType: string } | { error: string; status: number }> {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  const voiceId = process.env.ELEVENLABS_VOICE_ID?.trim();
  if (!apiKey || !voiceId) {
    return { error: "ElevenLabs is in DEMO mode. Set ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID.", status: 503 };
  }

  const speed = options?.speed ? Math.max(0.7, Math.min(1.2, options.speed)) : 1.0;

  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: text.slice(0, 2500),
        model_id: getElevenLabsModel(),
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.78,
          speed,
        },
      }),
    },
  );

  if (!res.ok || !res.body) {
    const raw = await res.text().catch(() => "");
    const detail = extractElevenLabsError(raw, res.status, "ElevenLabs TTS error");
    if (res.status === 401) {
      return { error: `ElevenLabs 401: ${detail}`, status: 401 };
    }
    if (raw.toLowerCase().includes("not available for free")) {
      return {
        error: "ElevenLabs: community library voices are not available on the free plan. Switch to a Default or Voice Design voice.",
        status: 402,
      };
    }
    if (res.status === 429) {
      return { error: `ElevenLabs 429: ${detail}`, status: 429 };
    }
    return { error: detail, status: res.status || 502 };
  }

  return { stream: res.body, contentType: "audio/mpeg" };
}

export async function synthesizeSpeechBuffer(text: string): Promise<Buffer | null> {
  const res = await synthesizeSpeechStream(text);
  if ("error" in res) return null;
  const arr = await new Response(res.stream).arrayBuffer();
  return Buffer.from(arr);
}

export async function transcribeAudio(
  audioBlob: Blob,
  filename = "audio.webm",
): Promise<{ text: string } | { error: string; status: number }> {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    return { error: "ELEVENLABS_API_KEY is not configured.", status: 503 };
  }

  const form = new FormData();
  form.append("file", audioBlob, filename);
  form.append("model_id", "scribe_v1");

  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", {
    method: "POST",
    headers: { "xi-api-key": apiKey },
    body: form,
  });

  if (!res.ok) {
    const raw = await res.text().catch(() => "");
    return { error: extractElevenLabsError(raw, res.status, "ElevenLabs STT error"), status: res.status };
  }

  const data = (await res.json()) as { text?: string };
  return { text: (data.text ?? "").trim() };
}
