import "server-only";
import { seedApprovals, seedMemories, seedTasks, seedWatchlist } from "@/lib/seeds";
import { redactSecrets } from "@/lib/security";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import type { ActionLogEntry, ApprovalRequest, IntegrationMode, MemoryItem, TaskItem, WatchItem } from "@/lib/types";

interface LocalServerDb {
  memories: MemoryItem[];
  tasks: TaskItem[];
  approvals: ApprovalRequest[];
  actionLog: ActionLogEntry[];
  watchlist: WatchItem[];
  settings: Record<string, unknown>;
}

const g = globalThis as unknown as { __ultronLocalDb?: LocalServerDb; __ultronSbWarned?: boolean };

function localDb(): LocalServerDb {
  if (!g.__ultronLocalDb) {
    g.__ultronLocalDb = {
      memories: seedMemories(),
      tasks: seedTasks(),
      approvals: seedApprovals(),
      actionLog: [],
      watchlist: seedWatchlist(),
      settings: {
        paused: false,
        longTermMemory: true,
        autoSpeak: true,
        telegramVoiceReplies: true,
        telegramOutput: true,
        briefingMorning: true,
        briefingEvening: true,
        briefingWeekly: true,
        keyRotationDate: null,
        lastBackupDate: null,
      },
    };
  }
  return g.__ultronLocalDb;
}

function warnSb(op: string, err: { code?: string; message?: string }) {
  if (!g.__ultronSbWarned) {
    g.__ultronSbWarned = true;
    console.warn(`[ultron/supabase] ${op} failed (${err.code ?? "err"}: ${err.message ?? "unknown"}). Falling back to local store.`);
  }
}

export function getMemoryMode(): IntegrationMode {
  return isSupabaseConfigured() ? "live" : "demo";
}

/* ───────────── Memories ───────────── */
export async function listMemories(): Promise<MemoryItem[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return localDb().memories;
  const { data, error } = await sb.from("memories").select("id, key, value, created_at").order("created_at", { ascending: true });
  if (error) {
    warnSb("memories.select", error);
    return localDb().memories;
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    key: r.key,
    value: r.value,
    createdAt: r.created_at,
  }));
}

export async function addMemory(key: string, value: string): Promise<MemoryItem> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const item: MemoryItem = { id: crypto.randomUUID(), key, value, createdAt: new Date().toISOString() };
    localDb().memories.push(item);
    return item;
  }
  const { data, error } = await sb.from("memories").insert({ key, value }).select("id, key, value, created_at").single();
  if (error || !data) {
    warnSb("memories.insert", error ?? { message: "empty" });
    const item: MemoryItem = { id: crypto.randomUUID(), key, value, createdAt: new Date().toISOString() };
    localDb().memories.push(item);
    return item;
  }
  return { id: data.id, key: data.key, value: data.value, createdAt: data.created_at };
}

export async function updateMemory(id: string, key: string, value: string): Promise<MemoryItem | null> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const idx = localDb().memories.findIndex((m) => m.id === id);
    if (idx === -1) return null;
    localDb().memories[idx] = { ...localDb().memories[idx], key, value };
    return localDb().memories[idx];
  }
  const { data, error } = await sb.from("memories").update({ key, value }).eq("id", id).select("id, key, value, created_at").maybeSingle();
  if (error) {
    warnSb("memories.update", error);
    const idx = localDb().memories.findIndex((m) => m.id === id);
    if (idx === -1) return null;
    localDb().memories[idx] = { ...localDb().memories[idx], key, value };
    return localDb().memories[idx];
  }
  return data ? { id: data.id, key: data.key, value: data.value, createdAt: data.created_at } : null;
}

export async function deleteMemory(idOrQuery: string): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const before = localDb().memories.length;
    const q = idOrQuery.toLowerCase();
    localDb().memories = localDb().memories.filter(
      (m) => m.id !== idOrQuery && !m.key.toLowerCase().includes(q) && !m.value.toLowerCase().includes(q),
    );
    return localDb().memories.length < before;
  }
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrQuery);
  if (isUuid) {
    const { error } = await sb.from("memories").delete().eq("id", idOrQuery);
    if (!error) return true;
    warnSb("memories.delete", error);
  }
  const all = await listMemories();
  const q = idOrQuery.toLowerCase();
  const match = all.find((m) => m.id === idOrQuery || m.key.toLowerCase().includes(q) || m.value.toLowerCase().includes(q));
  if (!match) return false;
  const { error } = await sb.from("memories").delete().eq("id", match.id);
  if (error) {
    localDb().memories = localDb().memories.filter((m) => m.id !== match.id);
  }
  return true;
}

export async function selectRelevantMemories(query: string, limit = 10): Promise<MemoryItem[]> {
  const all = await listMemories();
  if (all.length <= 30) return all;

  const sb = getSupabaseAdmin();
  if (sb && process.env.GEMINI_API_KEY?.trim()) {
    try {
      const { embedText } = await import("@/lib/integrations/embeddings");
      const vec = await embedText(query, "RETRIEVAL_QUERY");
      if (vec) {
        const { data } = await sb.rpc("match_memories", { query_embedding: vec, match_count: limit });
        if (Array.isArray(data) && data.length > 0) {
          return data.map((r: { id: string; key: string; value: string; created_at: string }) => ({
            id: r.id,
            key: r.key,
            value: r.value,
            createdAt: r.created_at,
          }));
        }
      }
    } catch {
      /* fallback */
    }
  }

  const words = new Set(query.toLowerCase().split(/\W+/).filter((w) => w.length > 2));
  return [...all]
    .sort((a, b) => {
      const sa = `${a.key} ${a.value}`.toLowerCase().split(/\W+/).filter((w) => words.has(w)).length;
      const sbScore = `${b.key} ${b.value}`.toLowerCase().split(/\W+/).filter((w) => words.has(w)).length;
      return sbScore - sa;
    })
    .slice(0, limit);
}

/* ───────────── Tasks (Level 1 + Module B v2) ───────────── */
function mapTaskRow(r: Record<string, unknown>): TaskItem {
  const pr = Number(r.priority ?? 2);
  return {
    id: String(r.id),
    title: String(r.title),
    notes: r.notes ? String(r.notes) : undefined,
    priority: pr === 1 || pr === 2 || pr === 3 ? pr : 2,
    project: r.project ? String(r.project) : undefined,
    dueAt: r.due_at ? String(r.due_at) : undefined,
    remindAt: r.remind_at ? String(r.remind_at) : undefined,
    repeatRule: r.repeat_rule ? String(r.repeat_rule) : undefined,
    remindedAt: r.reminded_at ? String(r.reminded_at) : undefined,
    doneAt: r.done_at ? String(r.done_at) : undefined,
    done: Boolean(r.done),
    source: String(r.source ?? "manual"),
  };
}

export async function listTasks(): Promise<TaskItem[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return localDb().tasks;
  const { data, error } = await sb.from("tasks").select("*").order("created_at", { ascending: false });
  if (error) {
    warnSb("tasks.select", error);
    return localDb().tasks;
  }
  return (data ?? []).map(mapTaskRow);
}

export async function addTask(input: Omit<TaskItem, "id" | "done"> & { done?: boolean }): Promise<TaskItem> {
  const fallbackTask = (): TaskItem => {
    const t: TaskItem = {
      id: crypto.randomUUID(),
      title: input.title,
      notes: input.notes,
      priority: input.priority ?? 2,
      project: input.project,
      dueAt: input.dueAt,
      remindAt: input.remindAt,
      repeatRule: input.repeatRule,
      done: Boolean(input.done),
      source: input.source || "manual",
    };
    localDb().tasks.unshift(t);
    return t;
  };

  const sb = getSupabaseAdmin();
  if (!sb) return fallbackTask();

  const row: Record<string, unknown> = {
    title: input.title,
    due_at: input.dueAt ?? null,
    done: Boolean(input.done),
    source: input.source || "manual",
    notes: input.notes ?? null,
    priority: input.priority ?? 2,
    project: input.project ?? null,
    remind_at: input.remindAt ?? null,
    repeat_rule: input.repeatRule ?? null,
  };
  const { data, error } = await sb.from("tasks").insert(row).select("*").single();
  if (error) {
    const { data: baseData, error: baseErr } = await sb
      .from("tasks")
      .insert({ title: input.title, due_at: input.dueAt ?? null, done: Boolean(input.done), source: input.source || "manual" })
      .select("*")
      .single();
    if (baseErr || !baseData) {
      warnSb("tasks.insert", baseErr ?? error);
      return fallbackTask();
    }
    return mapTaskRow(baseData);
  }
  return mapTaskRow(data);
}

export async function updateTask(id: string, fields: Partial<TaskItem>): Promise<TaskItem | null> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const idx = localDb().tasks.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    localDb().tasks[idx] = { ...localDb().tasks[idx], ...fields };
    return localDb().tasks[idx];
  }
  const patch: Record<string, unknown> = {};
  if (fields.title !== undefined) patch.title = fields.title;
  if (fields.notes !== undefined) patch.notes = fields.notes;
  if (fields.priority !== undefined) patch.priority = fields.priority;
  if (fields.project !== undefined) patch.project = fields.project;
  if (fields.dueAt !== undefined) patch.due_at = fields.dueAt;
  if (fields.remindAt !== undefined) patch.remind_at = fields.remindAt;
  if (fields.repeatRule !== undefined) patch.repeat_rule = fields.repeatRule;
  if (fields.remindedAt !== undefined) patch.reminded_at = fields.remindedAt;
  if (fields.done !== undefined) {
    patch.done = fields.done;
    patch.done_at = fields.done ? new Date().toISOString() : null;
  }
  const { data, error } = await sb.from("tasks").update(patch).eq("id", id).select("*").maybeSingle();
  if (error) {
    warnSb("tasks.update", error);
    const idx = localDb().tasks.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    localDb().tasks[idx] = { ...localDb().tasks[idx], ...fields };
    return localDb().tasks[idx];
  }
  return data ? mapTaskRow(data) : null;
}

export async function deleteTask(id: string): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const before = localDb().tasks.length;
    localDb().tasks = localDb().tasks.filter((t) => t.id !== id);
    return localDb().tasks.length < before;
  }
  const { error } = await sb.from("tasks").delete().eq("id", id);
  if (error) {
    warnSb("tasks.delete", error);
    const before = localDb().tasks.length;
    localDb().tasks = localDb().tasks.filter((t) => t.id !== id);
    return localDb().tasks.length < before;
  }
  return true;
}

/* ───────────── Watchlist ───────────── */
export async function listWatchlist(): Promise<WatchItem[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return localDb().watchlist;
  const { data, error } = await sb.from("watchlist").select("id, ticker, exchange").order("created_at", { ascending: true });
  if (error) {
    warnSb("watchlist.select", error);
    return localDb().watchlist;
  }
  return data && data.length > 0 ? data : localDb().watchlist;
}

export async function addWatchItem(ticker: string, exchange: string): Promise<WatchItem> {
  const t = ticker.trim().toUpperCase();
  const fallback = (): WatchItem => {
    const existing = localDb().watchlist.find((w) => w.ticker === t && w.exchange === exchange);
    if (existing) return existing;
    const item = { id: crypto.randomUUID(), ticker: t, exchange };
    localDb().watchlist.push(item);
    return item;
  };
  const sb = getSupabaseAdmin();
  if (!sb) return fallback();
  const { data, error } = await sb
    .from("watchlist")
    .upsert({ ticker: t, exchange }, { onConflict: "ticker,exchange" })
    .select("id, ticker, exchange")
    .single();
  if (error || !data) {
    warnSb("watchlist.upsert", error ?? { message: "empty" });
    return fallback();
  }
  return data;
}

export async function removeWatchItem(id: string): Promise<void> {
  const sb = getSupabaseAdmin();
  localDb().watchlist = localDb().watchlist.filter((w) => w.id !== id);
  if (!sb) return;
  const { error } = await sb.from("watchlist").delete().eq("id", id);
  if (error) warnSb("watchlist.delete", error);
}

/* ───────────── Approvals ───────────── */
export async function listApprovals(): Promise<ApprovalRequest[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return localDb().approvals;
  const { data, error } = await sb.from("approvals").select("*").order("created_at", { ascending: false }).limit(50);
  if (error) {
    warnSb("approvals.select", error);
    return localDb().approvals;
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    tool: r.tool,
    title: r.title || r.tool,
    summary: r.summary || JSON.stringify(r.payload ?? {}),
    payload: (r.payload as Record<string, unknown>) ?? {},
    status: r.status as ApprovalRequest["status"],
    createdAt: r.created_at,
    decidedAt: r.decided_at ?? undefined,
  }));
}

export async function createApproval(req: Omit<ApprovalRequest, "id" | "status" | "createdAt">): Promise<ApprovalRequest> {
  const fallback = (): ApprovalRequest => {
    const item: ApprovalRequest = {
      ...req,
      id: crypto.randomUUID(),
      status: "pending",
      createdAt: new Date().toISOString(),
    };
    localDb().approvals.unshift(item);
    return item;
  };
  const sb = getSupabaseAdmin();
  if (!sb) return fallback();
  const { data, error } = await sb
    .from("approvals")
    .insert({
      tool: req.tool,
      title: req.title,
      summary: req.summary,
      payload: req.payload,
      status: "pending",
    })
    .select("*")
    .single();
  if (error || !data) {
    warnSb("approvals.insert", error ?? { message: "empty" });
    return fallback();
  }
  return {
    id: data.id,
    tool: data.tool,
    title: data.title,
    summary: data.summary,
    payload: data.payload ?? {},
    status: data.status,
    createdAt: data.created_at,
  };
}

export async function getApproval(id: string): Promise<ApprovalRequest | null> {
  const sb = getSupabaseAdmin();
  if (!sb) return localDb().approvals.find((a) => a.id === id) ?? null;
  const { data, error } = await sb.from("approvals").select("*").eq("id", id).maybeSingle();
  if (error) {
    warnSb("approvals.get", error);
    return localDb().approvals.find((a) => a.id === id) ?? null;
  }
  if (!data) return localDb().approvals.find((a) => a.id === id) ?? null;
  return {
    id: data.id,
    tool: data.tool,
    title: data.title,
    summary: data.summary,
    payload: data.payload ?? {},
    status: data.status,
    createdAt: data.created_at,
    decidedAt: data.decided_at ?? undefined,
  };
}

export async function updateApproval(
  id: string,
  patch: Partial<Pick<ApprovalRequest, "status" | "payload" | "summary" | "decidedAt">>,
): Promise<ApprovalRequest | null> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const idx = localDb().approvals.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    localDb().approvals[idx] = { ...localDb().approvals[idx], ...patch };
    return localDb().approvals[idx];
  }
  const row: Record<string, unknown> = {};
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.payload !== undefined) row.payload = patch.payload;
  if (patch.summary !== undefined) row.summary = patch.summary;
  if (patch.decidedAt !== undefined) row.decided_at = patch.decidedAt;
  const { data, error } = await sb.from("approvals").update(row).eq("id", id).select("*").maybeSingle();
  if (error) {
    warnSb("approvals.update", error);
    const idx = localDb().approvals.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    localDb().approvals[idx] = { ...localDb().approvals[idx], ...patch };
    return localDb().approvals[idx];
  }
  return data
    ? {
        id: data.id,
        tool: data.tool,
        title: data.title,
        summary: data.summary,
        payload: data.payload ?? {},
        status: data.status,
        createdAt: data.created_at,
        decidedAt: data.decided_at ?? undefined,
      }
    : null;
}

/* ───────────── Action Log ───────────── */
export async function logAction(tool: string, input: Record<string, unknown>, result: string, ok = true): Promise<ActionLogEntry> {
  const safeInput = redactSecrets(input);
  const localEntry: ActionLogEntry = {
    id: crypto.randomUUID(),
    tool,
    input: safeInput,
    result,
    ok,
    createdAt: new Date().toISOString(),
  };
  const sb = getSupabaseAdmin();
  if (!sb) {
    localDb().actionLog = [localEntry, ...localDb().actionLog].slice(0, 200);
    return localEntry;
  }
  const { data, error } = await sb
    .from("action_log")
    .insert({ tool, input: safeInput, result: { message: result }, ok })
    .select("*")
    .single();
  if (error || !data) {
    localDb().actionLog = [localEntry, ...localDb().actionLog].slice(0, 200);
    return localEntry;
  }
  return {
    id: data.id,
    tool: data.tool,
    input: (data.input as Record<string, unknown>) ?? safeInput,
    result: typeof data.result?.message === "string" ? data.result.message : JSON.stringify(data.result),
    ok: Boolean(data.ok),
    createdAt: data.created_at,
  };
}

export async function listActionLogs(limit = 100): Promise<ActionLogEntry[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return localDb().actionLog.slice(0, limit);
  const { data, error } = await sb.from("action_log").select("*").order("created_at", { ascending: false }).limit(limit);
  if (error) {
    warnSb("action_log.select", error);
    return localDb().actionLog.slice(0, limit);
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    tool: r.tool,
    input: (r.input as Record<string, unknown>) ?? {},
    result: typeof r.result?.message === "string" ? r.result.message : JSON.stringify(r.result ?? ""),
    ok: Boolean(r.ok),
    createdAt: r.created_at,
  }));
}

/* ───────────── App Settings ───────────── */
export async function getServerSetting<T = unknown>(key: string, fallback: T): Promise<T> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return key in localDb().settings ? (localDb().settings[key] as T) : fallback;
  }
  try {
    const { data, error } = await sb.from("app_settings").select("value").eq("key", key).maybeSingle();
    if (error) return key in localDb().settings ? (localDb().settings[key] as T) : fallback;
    return data?.value !== undefined ? (data.value as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function setServerSetting(key: string, value: unknown): Promise<void> {
  localDb().settings[key] = value;
  const sb = getSupabaseAdmin();
  if (!sb) return;
  try {
    await sb.from("app_settings").upsert({
      key,
      value,
      updated_at: new Date().toISOString(),
    });
  } catch {
    /* ignore */
  }
}

export async function isUltronPaused(): Promise<boolean> {
  return Boolean(await getServerSetting<boolean>("paused", false));
}
