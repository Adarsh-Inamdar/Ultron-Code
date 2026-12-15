import "server-only";
import { getGeminiClient } from "@/lib/integrations/gemini";
import { getGeminiEmbedModel } from "@/lib/integrations/status";
import { getSupabaseAdmin } from "@/lib/supabase";

/** Generates a deterministic 768-d unit vector for DEMO mode so semantic similarity still works locally. */
export function deterministicMockVector(text: string): number[] {
  const vec = new Array<number>(768).fill(0);
  const words = text.toLowerCase().split(/\W+/).filter(Boolean);
  for (const w of words) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i++) {
      h ^= w.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const idx = Math.abs(h) % 768;
    vec[idx] += 1;
    vec[(idx + 17) % 768] += 0.5;
  }
  const norm = Math.sqrt(vec.reduce((s, x) => s + x * x, 0)) || 1;
  return vec.map((x) => x / norm);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom ? dot / denom : 0;
}

export async function embedText(
  text: string,
  taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY" = "RETRIEVAL_DOCUMENT",
): Promise<number[] | null> {
  const clean = text.trim();
  if (!clean) return null;

  const ai = getGeminiClient();
  if (!ai) {
    return deterministicMockVector(clean);
  }

  try {
    const res = await ai.models.embedContent({
      model: getGeminiEmbedModel(),
      contents: clean,
      config: {
        taskType,
        outputDimensionality: 768,
      },
    });
    const values = res.embeddings?.[0]?.values;
    if (Array.isArray(values) && values.length === 768) {
      return values;
    }
    if (Array.isArray(values) && values.length > 0) {
      return values.slice(0, 768);
    }
  } catch (err) {
    console.error("Embedding error:", err);
  }
  return null;
}

export async function embedNoteInSupabase(noteId: string, title: string, summary: string, body: string) {
  const sb = getSupabaseAdmin();
  if (!sb) return;
  const text = `${title}\n${summary}\n${body.slice(0, 1500)}`;
  const vec = await embedText(text, "RETRIEVAL_DOCUMENT");
  if (!vec) return;
  try {
    await sb.from("notes").update({ embedding: vec }).eq("id", noteId);
  } catch {
    /* ignore if semantic.sql hasn't been applied yet */
  }
}

export async function embedMemoryInSupabase(memoryId: string, key: string, value: string) {
  const sb = getSupabaseAdmin();
  if (!sb) return;
  const vec = await embedText(`${key}: ${value}`, "RETRIEVAL_DOCUMENT");
  if (!vec) return;
  try {
    await sb.from("memories").update({ embedding: vec }).eq("id", memoryId);
  } catch {
    /* ignore if semantic.sql hasn't been applied yet */
  }
}
