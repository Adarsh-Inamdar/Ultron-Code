import "server-only";
import { sendNotification, setVapidDetails } from "web-push";
import { addTask, listTasks, logAction, updateTask } from "@/lib/integrations/memory";
import { getSupabaseAdmin } from "@/lib/supabase";

export interface PushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

const g = globalThis as unknown as { __ultronPushSubs?: PushSubscriptionRecord[] };
const localSubs = () => (g.__ultronPushSubs ??= []);

export function isPushConfigured(): boolean {
  return Boolean(
    (process.env.VAPID_PUBLIC_KEY?.trim() || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim()) &&
      process.env.VAPID_PRIVATE_KEY?.trim(),
  );
}

export function getVapidPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY?.trim() || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null;
}

function configureWebPush(): boolean {
  const pub = getVapidPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim();
  const subj = process.env.VAPID_SUBJECT?.trim() || "mailto:ultron@localhost";
  if (!pub || !priv) return false;
  setVapidDetails(subj, pub, priv);
  return true;
}

export async function savePushSubscription(sub: PushSubscriptionRecord): Promise<void> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    const list = localSubs().filter((s) => s.endpoint !== sub.endpoint);
    list.push(sub);
    g.__ultronPushSubs = list;
    return;
  }
  await sb.from("push_subscriptions").upsert(
    { endpoint: sub.endpoint, keys: sub.keys },
    { onConflict: "endpoint" },
  );
}

export async function listPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return localSubs();
  const { data } = await sb.from("push_subscriptions").select("endpoint, keys");
  return (data ?? []).map((r) => ({
    endpoint: String(r.endpoint),
    keys: r.keys as { p256dh: string; auth: string },
  }));
}

export async function sendPushNotification(payload: {
  title: string;
  body: string;
  url?: string;
}): Promise<{ sent: number; failed: number; demo?: boolean }> {
  if (!configureWebPush()) {
    return { sent: 0, failed: 0, demo: true };
  }
  const subs = await listPushSubscriptions();
  let sent = 0;
  let failed = 0;
  const sb = getSupabaseAdmin();

  for (const sub of subs) {
    try {
      await sendNotification(sub, JSON.stringify(payload));
      sent++;
    } catch (err: unknown) {
      failed++;
      const status = (err as { statusCode?: number }).statusCode;
      if ((status === 404 || status === 410) && sb) {
        await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      }
    }
  }
  return { sent, failed };
}

/** Computes next occurrence ISO timestamp for repeat rules: DAILY, WEEKDAYS, WEEKLY;BYDAY=TU, MONTHLY;BYMONTHDAY=1. */
export function computeNextRepeat(repeatRule: string, fromIso?: string): string {
  const base = fromIso ? new Date(fromIso) : new Date();
  const next = new Date(base.getTime());
  const rule = repeatRule.toUpperCase();

  if (rule === "DAILY") {
    next.setDate(next.getDate() + 1);
  } else if (rule === "WEEKDAYS") {
    do {
      next.setDate(next.getDate() + 1);
    } while (next.getDay() === 0 || next.getDay() === 6);
  } else if (rule.startsWith("WEEKLY")) {
    next.setDate(next.getDate() + 7);
  } else if (rule.startsWith("MONTHLY")) {
    next.setMonth(next.getMonth() + 1);
  } else {
    next.setDate(next.getDate() + 1);
  }
  return next.toISOString();
}

export async function completeTaskWithRepeat(taskId: string) {
  const all = await listTasks();
  const target = all.find((t) => t.id === taskId);
  if (!target) return null;

  const updated = await updateTask(taskId, { done: true, doneAt: new Date().toISOString() });
  let nextTask = null;
  if (target.repeatRule && !target.done) {
    const nextDue = target.dueAt ? computeNextRepeat(target.repeatRule, target.dueAt) : undefined;
    const nextRemind = target.remindAt ? computeNextRepeat(target.repeatRule, target.remindAt) : undefined;
    nextTask = await addTask({
      title: target.title,
      notes: target.notes,
      priority: target.priority,
      project: target.project,
      dueAt: nextDue,
      remindAt: nextRemind,
      repeatRule: target.repeatRule,
      source: target.source,
    });
  }
  return { updated, nextTask };
}

export async function processDueReminders(): Promise<{ checked: number; notified: number }> {
  const tasks = await listTasks();
  const now = Date.now();
  const due = tasks.filter(
    (t) => !t.done && t.remindAt && !t.remindedAt && new Date(t.remindAt).getTime() <= now,
  );

  let notified = 0;
  for (const t of due) {
    const res = await sendPushNotification({
      title: t.priority === 1 ? `🔥 High Priority: ${t.title}` : `⏰ Ultron Reminder`,
      body: t.title,
      url: "/tasks",
    });
    await updateTask(t.id, { remindedAt: new Date().toISOString() });
    await logAction("reminder_push", { taskId: t.id, title: t.title }, `Sent=${res.sent}`);
    notified++;
  }

  return { checked: tasks.length, notified };
}
