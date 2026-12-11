"use client";

// Tiny client store with localStorage persistence (demo/local mode).
// Phase 5 swaps memories/tasks/watchlist to Supabase when SUPABASE_URL is set.

import { useSyncExternalStore } from "react";
import type { ActionLogEntry, ApprovalRequest, MemoryItem, TaskItem, WatchItem } from "./types";
import { seedApprovals, seedMemories, seedTasks, seedWatchlist } from "./seeds";

export interface Settings {
  autoSpeak: boolean;
  muted: boolean;
  wakeWord: boolean;
  allowUploads: boolean;
  paused: boolean;
  longTermMemory: boolean;
  voiceSpeed: number;
}

export interface UltronState {
  settings: Settings;
  approvals: ApprovalRequest[];
  actionLog: ActionLogEntry[];
  memories: MemoryItem[];
  tasks: TaskItem[];
  watchlist: WatchItem[];
}

const STORAGE_KEY = "ultron:v1";

const defaults = (): UltronState => ({
  settings: {
    autoSpeak: true,
    muted: false,
    wakeWord: false,
    allowUploads: false,
    paused: false,
    longTermMemory: true,
    voiceSpeed: 1,
  },
  approvals: seedApprovals(),
  actionLog: [],
  memories: seedMemories(),
  tasks: seedTasks(),
  watchlist: seedWatchlist(),
});

const serverState = defaults();
let state: UltronState | null = null;
const listeners = new Set<() => void>();

function load(): UltronState {
  if (state) return state;
  const base = defaults();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<UltronState>;
      state = { ...base, ...saved, settings: { ...base.settings, ...saved.settings } };
      return state;
    }
  } catch {
    /* storage blocked or corrupt — fall back to defaults */
  }
  state = base;
  return state;
}

function persist(s: UltronState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* ignore quota / private mode */
  }
}

export function getState(): UltronState {
  return typeof window === "undefined" ? serverState : load();
}

export function setState(fn: (s: UltronState) => UltronState) {
  state = fn(load());
  persist(state);
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Select a stable slice (don't build new objects inside the selector). */
export function useUltron<T>(selector: (s: UltronState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(load()),
    () => selector(serverState),
  );
}

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

/* ───────────── actions ───────────── */

export const actions = {
  setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    setState((s) => ({ ...s, settings: { ...s.settings, [key]: value } }));
  },

  log(tool: string, input: Record<string, unknown>, result: string, ok = true) {
    const entry: ActionLogEntry = { id: uid(), tool, input, result, ok, createdAt: new Date().toISOString() };
    setState((s) => ({ ...s, actionLog: [entry, ...s.actionLog].slice(0, 200) }));
  },

  requestApproval(req: Omit<ApprovalRequest, "id" | "status" | "createdAt">) {
    const item: ApprovalRequest = { ...req, id: uid(), status: "pending", createdAt: new Date().toISOString() };
    setState((s) => ({ ...s, approvals: [item, ...s.approvals] }));
    return item.id;
  },

  decideApproval(id: string, status: "approved" | "cancelled") {
    const target = getState().approvals.find((a) => a.id === id);
    setState((s) => ({
      ...s,
      approvals: s.approvals.map((a) => (a.id === id ? { ...a, status, decidedAt: new Date().toISOString() } : a)),
    }));
    if (target) actions.log(target.tool, target.payload, status === "approved" ? "Approved (demo — not executed)" : "Cancelled by user", status === "approved");
  },

  editApproval(id: string, payload: Record<string, unknown>, summary?: string) {
    setState((s) => ({
      ...s,
      approvals: s.approvals.map((a) => (a.id === id ? { ...a, payload, summary: summary ?? a.summary } : a)),
    }));
  },

  addMemory(key: string, value: string) {
    const m: MemoryItem = { id: uid(), key, value, createdAt: new Date().toISOString() };
    setState((s) => ({ ...s, memories: [...s.memories, m] }));
  },
  updateMemory(id: string, key: string, value: string) {
    setState((s) => ({ ...s, memories: s.memories.map((m) => (m.id === id ? { ...m, key, value } : m)) }));
  },
  deleteMemory(id: string) {
    setState((s) => ({ ...s, memories: s.memories.filter((m) => m.id !== id) }));
  },

  addTask(title: string, dueAt?: string, source: TaskItem["source"] = "manual") {
    const t: TaskItem = { id: uid(), title, dueAt, done: false, source };
    setState((s) => ({ ...s, tasks: [t, ...s.tasks] }));
  },
  toggleTask(id: string) {
    setState((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)) }));
  },
  deleteTask(id: string) {
    setState((s) => ({ ...s, tasks: s.tasks.filter((t) => t.id !== id) }));
  },

  addWatch(ticker: string, exchange: string) {
    const t = ticker.trim().toUpperCase();
    if (!t || getState().watchlist.some((w) => w.ticker === t)) return;
    setState((s) => ({ ...s, watchlist: [...s.watchlist, { id: uid(), ticker: t, exchange }] }));
  },
  removeWatch(id: string) {
    setState((s) => ({ ...s, watchlist: s.watchlist.filter((w) => w.id !== id) }));
  },

  resetDemo() {
    setState(() => defaults());
  },
};
