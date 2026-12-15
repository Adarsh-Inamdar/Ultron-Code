import "server-only";
import { GoogleGenAI, type Content, type FunctionDeclaration, type Part, Type } from "@google/genai";
import { z } from "zod";
import { getGeminiModel } from "@/lib/integrations/status";

let client: GoogleGenAI | null = null;
let clientKey = "";
let resolvedModelCache: { configured: string; resolved: string } | null = null;

const FALLBACK_FLASH_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.7-flash",
  "gemini-3-flash-preview",
];

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  if (!client || clientKey !== key) {
    client = new GoogleGenAI({ apiKey: key });
    clientKey = key;
    resolvedModelCache = null;
  }
  return client;
}

export function getActiveGeminiModel(): string {
  const configured = getGeminiModel();
  if (resolvedModelCache && resolvedModelCache.configured === configured) {
    return resolvedModelCache.resolved;
  }
  return configured;
}

export function isGeminiNotFoundError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = typeof err === "object" && err !== null && "status" in err ? Number((err as { status?: unknown }).status) : 0;
  return status === 404 || msg.includes("404") || /not found|not supported for generateContent/i.test(msg);
}

function modelScore(id: string): number {
  const lower = id.toLowerCase();
  if (!lower.startsWith("gemini-")) return -1;
  if (/-(tts|image|audio|live|robotics)\b|embedding|imagen|veo/.test(lower)) return -1;
  let score = 0;
  if (lower.includes("flash")) score += 100;
  if (lower.includes("lite")) score -= 10;
  if (lower.includes("pro")) score += 40;
  const verMatch = lower.match(/gemini-(\d+(?:\.\d+)?)/);
  if (verMatch) score += parseFloat(verMatch[1]) * 10;
  if (!lower.includes("exp") && !lower.includes("preview")) score += 5;
  return score;
}

/** Discovers an active Gemini Flash model via `models.list()` when the configured model is retired or 404s. */
export async function discoverWorkingFlashModel(ai: GoogleGenAI, failedModel: string): Promise<string | null> {
  const candidates: string[] = [];
  try {
    const pager = await ai.models.list({ config: { pageSize: 100 } });
    const liveIds: string[] = [];
    for await (const m of pager) {
      const id = (m.name ?? "").replace(/^models\//, "");
      if (!id || id === failedModel) continue;
      if (m.supportedActions && !m.supportedActions.includes("generateContent")) continue;
      if (modelScore(id) > 0) liveIds.push(id);
    }
    liveIds.sort((a, b) => modelScore(b) - modelScore(a));
    candidates.push(...liveIds);
  } catch {
    /* fall through to static candidates */
  }

  for (const fallback of FALLBACK_FLASH_MODELS) {
    if (fallback !== failedModel && !candidates.includes(fallback)) {
      candidates.push(fallback);
    }
  }

  const chosen = candidates[0] ?? null;
  if (chosen) {
    resolvedModelCache = { configured: getGeminiModel(), resolved: chosen };
    console.warn(`[ultron/gemini] Model '${failedModel}' not found; auto-resolved to '${chosen}'. Update GEMINI_MODEL in .env.`);
  }
  return chosen;
}

/** Runs a Gemini SDK operation, automatically falling back once if the configured model was retired (404). */
export async function withGeminiModelRetry<T>(
  fn: (model: string, ai: GoogleGenAI) => Promise<T>,
): Promise<T | null> {
  const ai = getGeminiClient();
  if (!ai) return null;

  const model = getActiveGeminiModel();
  try {
    return await fn(model, ai);
  } catch (err) {
    if (!isGeminiNotFoundError(err)) throw err;
    const fallback = await discoverWorkingFlashModel(ai, model);
    if (!fallback) throw err;
    return await fn(fallback, ai);
  }
}

export function mapGeminiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("401") || msg.includes("API_KEY_INVALID")) {
    return { status: 401, message: "Invalid GEMINI_API_KEY. Check AI Studio and update .env." };
  }
  if (msg.includes("403") || msg.includes("PERMISSION_DENIED")) {
    return { status: 403, message: "Gemini API permission denied. Enable Generative Language API in Google Cloud." };
  }
  if (isGeminiNotFoundError(err)) {
    return {
      status: 404,
      message: `Gemini model '${getActiveGeminiModel()}' not found. Set GEMINI_MODEL=gemini-3.8-flash in .env (from AI Studio).`,
    };
  }
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED")) {
    return { status: 429, message: "Gemini rate limit reached (429). Wait a moment and try again." };
  }
  return { status: 500, message: msg || "Gemini request failed." };
}

/** Runs a one-shot prompt and validates structured JSON output with Zod. */
export async function generateStructuredJson<T>(
  prompt: string,
  schema: z.ZodType<T>,
  systemInstruction?: string,
): Promise<T | null> {
  const res = await withGeminiModelRetry((model, ai) =>
    ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: "application/json",
      },
    }),
  );

  const text = res?.text?.trim();
  if (!text) return null;
  const parsed = JSON.parse(text);
  return schema.parse(parsed);
}

/** Simple text generation helper for tools, briefings, research notes, and documents. */
export async function generateGeminiText(
  contents: string | Content[] | Part[],
  systemInstruction?: string,
): Promise<string | null> {
  const res = await withGeminiModelRetry((model, ai) =>
    ai.models.generateContent({
      model,
      contents,
      config: systemInstruction ? { systemInstruction } : undefined,
    }),
  );

  return res?.text?.trim() ?? null;
}

/**
 * Converts a Zod object schema into a Gemini FunctionDeclaration parameter schema.
 * Supports string, number, boolean, enum, array, and optional/nullable wrappers.
 */
export function zodToGeminiSchema(zodSchema: z.ZodTypeAny): Record<string, unknown> {
  const def = (zodSchema as unknown as { _zod?: { def: Record<string, unknown> }; _def?: Record<string, unknown> })._zod?.def
    ?? (zodSchema as unknown as { _def?: Record<string, unknown> })._def
    ?? {};
  const typeName = String(def.type ?? def.typeName ?? "");
  const description = (zodSchema as unknown as { description?: string }).description;

  const withDesc = (obj: Record<string, unknown>) => (description ? { ...obj, description } : obj);

  if (typeName === "optional" || typeName === "nullable" || typeName === "default" || typeName === "ZodOptional" || typeName === "ZodNullable" || typeName === "ZodDefault") {
    const inner = (def.innerType as z.ZodTypeAny) ?? (def.schema as z.ZodTypeAny);
    return withDesc(inner ? zodToGeminiSchema(inner) : { type: Type.STRING });
  }

  if (typeName === "object" || typeName === "ZodObject") {
    const shapeRaw = typeof def.shape === "function" ? (def.shape as () => Record<string, z.ZodTypeAny>)() : (def.shape as Record<string, z.ZodTypeAny>) ?? {};
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [k, field] of Object.entries(shapeRaw)) {
      properties[k] = zodToGeminiSchema(field);
      const isOptional = typeof (field as { isOptional?: () => boolean }).isOptional === "function" && (field as { isOptional: () => boolean }).isOptional();
      if (!isOptional) required.push(k);
    }
    return withDesc({
      type: Type.OBJECT,
      properties,
      ...(required.length ? { required } : {}),
    });
  }

  if (typeName === "number" || typeName === "int" || typeName === "ZodNumber") {
    return withDesc({ type: Type.NUMBER });
  }
  if (typeName === "boolean" || typeName === "ZodBoolean") {
    return withDesc({ type: Type.BOOLEAN });
  }
  if (typeName === "enum" || typeName === "ZodEnum") {
    const entries = (def.entries as Record<string, string>) ?? {};
    const values = (def.values as string[]) ?? Object.values(entries);
    return withDesc({ type: Type.STRING, enum: values });
  }
  if (typeName === "array" || typeName === "ZodArray") {
    const item = (def.element as z.ZodTypeAny) ?? (def.type as z.ZodTypeAny);
    return withDesc({
      type: Type.ARRAY,
      items: item ? zodToGeminiSchema(item) : { type: Type.STRING },
    });
  }

  return withDesc({ type: Type.STRING });
}

export type GeminiFunctionDeclaration = FunctionDeclaration;
