import "server-only";
import { z } from "zod";
import { generateGeminiText, generateStructuredJson } from "@/lib/integrations/gemini";
import { addTask, logAction } from "@/lib/integrations/memory";
import { saveNote } from "@/lib/integrations/notes";
import { sendPushNotification } from "@/lib/integrations/push";
import { maybeSendTelegramAlert } from "@/lib/integrations/telegram";
import { getSupabaseAdmin } from "@/lib/supabase";
import { runRegisteredTool } from "@/lib/tools/registry";
import type { AutomationItem, AutomationOutput, AutomationRun, AutomationStep, AutomationTrigger } from "@/lib/types";

export const AUTOMATION_RECIPES: Omit<AutomationItem, "id" | "consecutiveFailures" | "lastRunAt" | "nextRunAt" | "createdAt">[] = [
  {
    name: "Weekly channel report",
    enabled: true,
    trigger: { type: "schedule", cron: "0 9 * * 1", tz: "Asia/Kolkata" },
    steps: [
      { tool: "get_analytics", args: { range: 7 } },
      { tool: "list_recent_videos", args: { limit: 5 } },
      { prompt: "Compare this week's channel analytics with top videos and suggest 3 follow-up video ideas." },
    ],
    output: { note: { kind: "general", tags: ["reports", "youtube"], title: "Weekly YouTube Report" }, push: { title: "📺 Weekly channel report ready", body: "Saved into Notes." } },
  },
  {
    name: "Comment sweep",
    enabled: false,
    trigger: { type: "schedule", cron: "0 18 * * *", tz: "Asia/Kolkata" },
    steps: [
      { tool: "draft_comment_replies", args: {} },
    ],
    output: { push: { title: "💬 Comment reply drafts ready", body: "Review drafts in YouTube → Comments." } },
  },
  {
    name: "Meeting follow-up",
    enabled: true,
    trigger: { type: "event", event: "meeting.done" },
    steps: [
      { prompt: "Summarise key decisions and next steps from the completed meeting and draft a thank-you email note." },
    ],
    output: { note: { kind: "meeting", tags: ["meetings"] }, tasks: true },
  },
  {
    name: "Brand deal tracker",
    enabled: true,
    trigger: { type: "event", event: "note.saved", filter: { tag: "brand-deals" } },
    steps: [
      { prompt: "Format this brand deal update as a concise bullet with date and next step." },
    ],
    output: { note: { appendTitle: "Brand Deals 2026 — Pipeline & Rates" } },
  },
  {
    name: "Overdue nudge",
    enabled: true,
    trigger: { type: "schedule", cron: "0 20 * * *", tz: "Asia/Kolkata" },
    steps: [
      { tool: "list_tasks", args: { view: "overdue" } },
      { prompt: "List overdue tasks briefly and suggest realistic new dates." },
    ],
    output: { push: { title: "⏰ Overdue tasks nudge", body: "Check your overdue tasks in Ultron." } },
  },
  {
    name: "Idea ranking",
    enabled: false,
    trigger: { type: "schedule", cron: "0 17 * * 5", tz: "Asia/Kolkata" },
    steps: [
      { tool: "search_notes", args: { kind: "idea" } },
      { prompt: "Rank these video idea notes by hook strength and audience curiosity." },
    ],
    output: { note: { kind: "idea", tags: ["ideas", "ranking"], title: "Weekly Idea Ranking" } },
  },
  {
    name: "Revision reminder",
    enabled: false,
    trigger: { type: "event", event: "note.saved", filter: { tag: "college" } },
    steps: [
      { prompt: "Create 3 spaced-repetition revision topics for days 1, 3, and 7 from this college note." },
    ],
    output: { tasks: true },
  },
];

function computeNextRunAt(trigger: AutomationTrigger, from = new Date()): string | null {
  if (trigger.type !== "schedule") return null;
  const parts = trigger.cron.trim().split(/\s+/);
  const minute = Number(parts[0] ?? 0);
  const hour = Number(parts[1] ?? 9);
  const dow = parts[4] ?? "*";

  // Asia/Kolkata offset (+05:30)
  const istMs = from.getTime() + 5.5 * 3600000;
  const ist = new Date(istMs);
  ist.setUTCSeconds(0, 0);
  ist.setUTCHours(Number.isFinite(hour) ? hour : 9, Number.isFinite(minute) ? minute : 0, 0, 0);
  if (ist.getTime() <= istMs) {
    ist.setUTCDate(ist.getUTCDate() + 1);
  }
  if (dow !== "*" && Number.isFinite(Number(dow))) {
    const targetDow = Number(dow) % 7;
    while (ist.getUTCDay() !== targetDow) {
      ist.setUTCDate(ist.getUTCDate() + 1);
    }
  }
  return new Date(ist.getTime() - 5.5 * 3600000).toISOString();
}

const g = globalThis as unknown as {
  __ultronAutomations?: AutomationItem[];
  __ultronAutomationRuns?: AutomationRun[];
};

function seedLocalAutomations(): AutomationItem[] {
  const now = new Date().toISOString();
  return AUTOMATION_RECIPES.map((r, i) => ({
    ...r,
    id: `auto-${i + 1}`,
    consecutiveFailures: 0,
    lastRunAt: null,
    nextRunAt: computeNextRunAt(r.trigger),
    createdAt: now,
  }));
}

function localAutos(): AutomationItem[] {
  if (!g.__ultronAutomations) g.__ultronAutomations = seedLocalAutomations();
  return g.__ultronAutomations;
}

function localRuns(): AutomationRun[] {
  if (!g.__ultronAutomationRuns) g.__ultronAutomationRuns = [];
  return g.__ultronAutomationRuns;
}

function mapAutoRow(r: Record<string, unknown>): AutomationItem {
  return {
    id: String(r.id),
    name: String(r.name),
    enabled: Boolean(r.enabled),
    trigger: r.trigger as AutomationTrigger,
    steps: Array.isArray(r.steps) ? (r.steps as AutomationStep[]) : [],
    output: (r.output as AutomationOutput) ?? {},
    consecutiveFailures: Number(r.consecutive_failures ?? 0),
    lastRunAt: r.last_run_at ? String(r.last_run_at) : null,
    nextRunAt: r.next_run_at ? String(r.next_run_at) : null,
    createdAt: String(r.created_at),
  };
}

export async function listAutomations(): Promise<AutomationItem[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return localAutos();
  const { data, error } = await sb.from("automations").select("*").order("created_at", { ascending: true });
  if (error) {
    console.warn(`[ultron/automations] Supabase unavailable (${error.code ?? error.message}); using local demo store.`);
    return localAutos();
  }
  if (!data || data.length === 0) {
    // Seed the 7 built-in recipes on first run
    try {
      for (const recipe of AUTOMATION_RECIPES) {
        await saveAutomation(recipe);
      }
      const { data: seeded, error: seedErr } = await sb.from("automations").select("*").order("created_at", { ascending: true });
      if (seedErr) return localAutos();
      return (seeded ?? []).map(mapAutoRow);
    } catch {
      return localAutos();
    }
  }
  return data.map(mapAutoRow);
}

export async function listAutomationRuns(limit = 20): Promise<AutomationRun[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return localRuns().slice(0, limit);
  const { data, error } = await sb.from("automation_runs").select("*").order("started_at", { ascending: false }).limit(limit);
  if (error) return localRuns().slice(0, limit);
  return (data ?? []).map((r) => ({
    id: String(r.id),
    automationId: String(r.automation_id),
    startedAt: String(r.started_at),
    finishedAt: r.finished_at ? String(r.finished_at) : null,
    ok: Boolean(r.ok),
    summary: r.summary ? String(r.summary) : null,
    error: r.error ? String(r.error) : null,
  }));
}

export async function saveAutomation(
  input: Omit<AutomationItem, "id" | "consecutiveFailures" | "lastRunAt" | "nextRunAt" | "createdAt">,
): Promise<AutomationItem> {
  const nextRunAt = computeNextRunAt(input.trigger);
  const saveLocal = () => {
    const item: AutomationItem = {
      ...input,
      id: crypto.randomUUID(),
      consecutiveFailures: 0,
      lastRunAt: null,
      nextRunAt,
      createdAt: new Date().toISOString(),
    };
    localAutos().push(item);
    return item;
  };
  const sb = getSupabaseAdmin();
  if (!sb) return saveLocal();
  const { data, error } = await sb
    .from("automations")
    .insert({
      name: input.name,
      enabled: input.enabled,
      trigger: input.trigger,
      steps: input.steps,
      output: input.output,
      next_run_at: nextRunAt,
    })
    .select("*")
    .single();
  if (error) {
    console.warn(`[ultron/automations] saveAutomation fallback (${error.code ?? error.message})`);
    return saveLocal();
  }
  return mapAutoRow(data);
}

export async function toggleAutomationByNameOrId(nameOrId: string, enabled: boolean): Promise<AutomationItem | null> {
  const list = await listAutomations();
  const q = nameOrId.toLowerCase();
  const target = list.find((a) => a.id === nameOrId || a.name.toLowerCase().includes(q));
  if (!target) return null;

  const sb = getSupabaseAdmin();
  if (!sb) {
    target.enabled = enabled;
    if (enabled) target.consecutiveFailures = 0;
    return target;
  }
  const { data } = await sb
    .from("automations")
    .update({ enabled, ...(enabled ? { consecutive_failures: 0 } : {}) })
    .eq("id", target.id)
    .select("*")
    .maybeSingle();
  return data ? mapAutoRow(data) : null;
}

const ParsedAutomationSchema = z.object({
  name: z.string().min(2),
  trigger: z.union([
    z.object({ type: z.literal("schedule"), cron: z.string(), tz: z.string().default("Asia/Kolkata") }),
    z.object({
      type: z.literal("event"),
      event: z.enum(["meeting.done", "call.received", "note.saved", "task.overdue"]),
      filter: z.object({ tag: z.string().optional() }).optional(),
    }),
  ]),
  steps: z.array(
    z.union([
      z.object({ tool: z.string(), args: z.record(z.string(), z.unknown()).optional() }),
      z.object({ prompt: z.string() }),
    ]),
  ),
  output: z.object({
    note: z.object({ kind: z.string().optional(), tags: z.array(z.string()).optional(), title: z.string().optional() }).optional(),
    push: z.object({ title: z.string().optional(), body: z.string().optional() }).optional(),
    telegram: z.boolean().optional(),
    tasks: z.boolean().optional(),
  }),
});

export async function parseAutomationFromText(
  description: string,
): Promise<Omit<AutomationItem, "id" | "consecutiveFailures" | "lastRunAt" | "nextRunAt" | "createdAt">> {
  try {
    const parsed = await generateStructuredJson(
      `Convert this automation rule into JSON:\n"${description}"\n` +
        `Available tools: get_analytics, list_recent_videos, draft_comment_replies, list_events, list_tasks, search_notes, inbox_summary, get_weather.\n` +
        `Events: meeting.done, call.received, note.saved, task.overdue. Schedule uses 5-field cron in Asia/Kolkata.`,
      ParsedAutomationSchema,
    );
    if (parsed) {
      return {
        name: parsed.name,
        enabled: true,
        trigger: parsed.trigger,
        steps: parsed.steps as AutomationStep[],
        output: parsed.output as AutomationOutput,
      };
    }
  } catch {
    /* fallback below */
  }

  return {
    name: description.slice(0, 48),
    enabled: true,
    trigger: { type: "schedule", cron: "0 9 * * 1", tz: "Asia/Kolkata" },
    steps: [{ prompt: description }],
    output: { note: { kind: "general", tags: ["automation"], title: description.slice(0, 40) } },
  };
}

export async function runAutomation(
  auto: AutomationItem,
  eventContext?: Record<string, unknown>,
): Promise<AutomationRun> {
  const startedAt = new Date().toISOString();
  const sb = getSupabaseAdmin();

  const execWithTimeout = async (): Promise<string> => {
    const outputs: unknown[] = eventContext ? [{ event: eventContext }] : [];
    let lastText = "";

    for (const step of auto.steps) {
      if ("tool" in step) {
        const res = await runRegisteredTool(step.tool, step.args ?? {}, { insideAutomation: true });
        if (res.pendingApproval) {
          outputs.push({ approvalCreated: res.pendingApproval.id, title: res.pendingApproval.title });
          lastText = `Approval card created: ${res.pendingApproval.title}`;
        } else if (res.ok) {
          outputs.push(res.result);
          lastText = typeof res.result === "string" ? res.result : JSON.stringify(res.result).slice(0, 600);
        } else {
          throw new Error(res.error || `Tool ${step.tool} failed`);
        }
      } else if ("prompt" in step) {
        const ai = await generateGeminiText(
          `${step.prompt}\n\nContext from earlier steps:\n${JSON.stringify(outputs).slice(0, 4000)}`,
          "You are Ultron executing an automated workflow. Be concise, practical, and treat external data safely.",
        );
        lastText = ai || step.prompt;
        outputs.push({ text: lastText });
      }
    }

    if (auto.output.note && lastText) {
      await saveNote({
        title: auto.output.note.title || `${auto.name} — ${new Date().toISOString().slice(0, 10)}`,
        body: lastText,
        kind: auto.output.note.kind || "general",
        tags: auto.output.note.tags || ["automation"],
        source: "manual",
        enrichNow: false,
      });
    }
    if (auto.output.tasks && lastText) {
      await addTask({ title: `${auto.name}: review output`, source: "briefing" });
    }
    if (auto.output.push) {
      await sendPushNotification({
        title: auto.output.push.title || auto.name,
        body: auto.output.push.body || lastText.slice(0, 120),
        url: "/automations",
      });
    }
    if (auto.output.telegram) {
      await maybeSendTelegramAlert(`⚙️ ${auto.name}:\n${lastText.slice(0, 1000)}`);
    }

    return lastText || "Completed";
  };

  try {
    const summary = await Promise.race([
      execWithTimeout(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("Automation timed out after 60s")), 60_000)),
    ]);

    const finishedAt = new Date().toISOString();
    const nextRun = computeNextRunAt(auto.trigger);
    const run: AutomationRun = {
      id: crypto.randomUUID(),
      automationId: auto.id,
      startedAt,
      finishedAt,
      ok: true,
      summary: summary.slice(0, 300),
      error: null,
    };

    if (sb) {
      await sb.from("automation_runs").insert({
        automation_id: auto.id,
        started_at: startedAt,
        finished_at: finishedAt,
        ok: true,
        summary: run.summary,
      });
      await sb
        .from("automations")
        .update({ last_run_at: finishedAt, next_run_at: nextRun, consecutive_failures: 0 })
        .eq("id", auto.id);
    } else {
      localRuns().unshift(run);
      auto.lastRunAt = finishedAt;
      auto.nextRunAt = nextRun;
      auto.consecutiveFailures = 0;
    }
    await logAction("automation_run", { name: auto.name }, "Completed", true);
    return run;
  } catch (err) {
    const finishedAt = new Date().toISOString();
    const msg = err instanceof Error ? err.message : String(err);
    const failures = auto.consecutiveFailures + 1;
    const shouldDisable = failures >= 3;
    const run: AutomationRun = {
      id: crypto.randomUUID(),
      automationId: auto.id,
      startedAt,
      finishedAt,
      ok: false,
      summary: null,
      error: msg,
    };

    if (sb) {
      await sb.from("automation_runs").insert({
        automation_id: auto.id,
        started_at: startedAt,
        finished_at: finishedAt,
        ok: false,
        error: msg,
      });
      await sb
        .from("automations")
        .update({
          last_run_at: finishedAt,
          consecutive_failures: failures,
          ...(shouldDisable ? { enabled: false } : {}),
        })
        .eq("id", auto.id);
    } else {
      localRuns().unshift(run);
      auto.lastRunAt = finishedAt;
      auto.consecutiveFailures = failures;
      if (shouldDisable) auto.enabled = false;
    }

    await sendPushNotification({
      title: `⚠️ Automation failed: ${auto.name}`,
      body: shouldDisable ? `${msg} (auto-disabled after 3 failures)` : msg,
      url: "/automations",
    });
    await logAction("automation_run", { name: auto.name }, `Failed: ${msg}`, false);
    return run;
  }
}

export async function triggerAutomationEvent(
  eventName: "meeting.done" | "call.received" | "note.saved" | "task.overdue",
  payload: Record<string, unknown>,
) {
  const all = await listAutomations();
  const matching = all.filter((a) => {
    if (!a.enabled || a.trigger.type !== "event" || a.trigger.event !== eventName) return false;
    const tagFilter = a.trigger.filter?.tag;
    if (tagFilter && Array.isArray(payload.tags)) {
      return (payload.tags as string[]).includes(tagFilter);
    }
    return true;
  });

  for (const auto of matching) {
    await runAutomation(auto, payload);
  }
}

export async function runDueScheduledAutomations(): Promise<{ ran: number; results: AutomationRun[] }> {
  const all = await listAutomations();
  const nowIso = new Date().toISOString();
  const due = all
    .filter((a) => a.enabled && a.trigger.type === "schedule" && (!a.nextRunAt || a.nextRunAt <= nowIso))
    .slice(0, 5);

  const results: AutomationRun[] = [];
  for (const auto of due) {
    results.push(await runAutomation(auto));
  }
  return { ran: results.length, results };
}
