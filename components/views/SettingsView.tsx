"use client";

import { motion } from "framer-motion";
import {
  Activity,
  Bell,
  Download,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  Power,
  Radio,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  Volume2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { GlassPanel } from "@/components/ultron/GlassPanel";
import { PageHeader } from "@/components/ultron/PageHeader";
import { ModeBadge, StepChip } from "@/components/ultron/StepChip";
import { toast } from "@/components/ultron/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { ServiceStatus } from "@/lib/integrations/status";
import { pop, stagger } from "@/lib/motion";
import { actions, useUltron, type Settings } from "@/lib/store";
import { fmtClock, fmtShortDate } from "@/lib/time";
import type { ActionLogEntry } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useUltronVoice } from "@/lib/voice";

const SECRET_KEYS = /key|token|secret|password|auth/i;
function redact(input: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(input).map(([k, v]) => [k, SECRET_KEYS.test(k) ? "••••" : v]));
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

interface AuthInfo {
  configured: boolean;
  signedIn: boolean;
  user: { name?: string | null; email?: string | null } | null;
  hasUploadScope: boolean;
  hasGmailScope: boolean;
}

interface ServerSettingsPayload {
  settings: {
    paused: boolean;
    briefingMorning: boolean;
    briefingEvening: boolean;
    briefingWeekly: boolean;
    telegramVoiceReplies: boolean;
    telegramOutput: boolean;
  };
  security: {
    keyRotationDate: string | null;
    lastBackupDate: string | null;
    failedSignins: { email: string; reason: string; at: string }[];
  };
  actionLog: ActionLogEntry[];
}

export function SettingsView({ statuses, voicePreview }: { statuses: ServiceStatus[]; voicePreview: string | null }) {
  const settings = useUltron((s) => s.settings);
  const localLog = useUltron((s) => s.actionLog);
  const voice = useUltronVoice();

  const [authInfo, setAuthInfo] = useState<AuthInfo | null>(null);
  const [serverData, setServerData] = useState<ServerSettingsPayload | null>(null);
  const [testingVoice, setTestingVoice] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [briefingPreview, setBriefingPreview] = useState<string | null>(null);
  const [reembedding, setReembedding] = useState(false);
  const [restoreDryRun, setRestoreDryRun] = useState<{
    preview: { notesCount: number; tasksCount: number; memoriesCount: number };
    rawBackup: Record<string, unknown>;
  } | null>(null);

  useEffect(() => {
    fetch("/api/auth/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: AuthInfo | null) => d && setAuthInfo(d))
      .catch(() => {});

    fetch("/api/settings")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: ServerSettingsPayload | null) => {
        if (d) {
          setServerData(d);
          actions.setSetting("paused", d.settings.paused);
        }
      })
      .catch(() => {});

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => setPushSubscribed(Boolean(sub)))
        .catch(() => {});
    }
  }, []);

  const patchServer = async (patch: Record<string, unknown>) => {
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => {});
  };

  const testVoice = async () => {
    voice.unlock();
    setTestingVoice(true);
    const res = await voice.speak("Hey Boss. Ultron voice systems are online and crystal clear.", settings.voiceSpeed);
    if (!res.played && res.error) {
      toast(res.error, res.demo ? "info" : "error");
    } else if (res.played && res.demo) {
      toast("Browser voice verified (ElevenLabs in Demo mode)");
    } else if (res.played) {
      toast("ElevenLabs voice verified ✓");
    }
    setTestingVoice(false);
  };

  const enablePush = async () => {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        toast("Web Push is not supported in this browser", "error");
        return;
      }
      const keyRes = await fetch("/api/push/subscribe");
      const keyJson = (await keyRes.json()) as { configured: boolean; publicKey: string | null };
      if (!keyJson.configured || !keyJson.publicKey) {
        toast("Add VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to .env.local first", "error");
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        toast("Notification permission denied", "error");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(keyJson.publicKey),
      });
      await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      setPushSubscribed(true);
      toast("Phone notifications enabled ✓");
    } catch {
      toast("Could not enable push notifications (use HTTPS or localhost)", "error");
    }
  };

  const sendTestPush = async () => {
    const res = await fetch("/api/push/subscribe", { method: "PUT" });
    const j = (await res.json()) as { sent?: number; demo?: boolean };
    if (j.demo) toast("Add VAPID keys in .env.local to send Web Push", "info");
    else toast(`Sent test notification (${j.sent ?? 0} device)`);
  };

  const handleBackupUpload = async (file: File) => {
    try {
      const text = await file.text();
      const json = JSON.parse(text) as Record<string, unknown>;
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dryRun: true, backup: json }),
      });
      const j = (await res.json()) as { preview?: { notesCount: number; tasksCount: number; memoriesCount: number }; error?: string };
      if (res.ok && j.preview) {
        setRestoreDryRun({ preview: j.preview, rawBackup: json });
      } else {
        toast(j.error || "Invalid backup JSON", "error");
      }
    } catch {
      toast("Upload a valid ultron-backup.json file", "error");
    }
  };

  const confirmRestore = async () => {
    if (!restoreDryRun) return;
    const res = await fetch("/api/backup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dryRun: false, backup: restoreDryRun.rawBackup }),
    });
    if (res.ok) {
      const j = (await res.json()) as { restored: { notes: number; tasks: number; memories: number } };
      toast(`Restored ${j.restored.notes} notes, ${j.restored.tasks} tasks, ${j.restored.memories} memories`);
      setRestoreDryRun(null);
    }
  };

  const mergedLog = serverData?.actionLog?.length ? serverData.actionLog : localLog;

  return (
    <div>
      <PageHeader label="System" title="Settings" />

      {/* Pause switch */}
      <motion.div
        variants={pop}
        initial="hidden"
        animate="show"
        className={cn("glass mb-6 flex flex-wrap items-center gap-4 p-5", settings.paused ? "border-danger/60! bg-danger/10!" : "")}
      >
        <div className={cn("grid size-12 place-items-center rounded-2xl", settings.paused ? "bg-danger text-white" : "bg-white/10 text-white")}>
          <Power className="size-6" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-display text-lg uppercase tracking-tight text-white">{settings.paused ? "Ultron is paused" : "Pause Ultron"}</div>
          <p className="text-sm text-mist">Turns off every tool action — uploads, replies, meetings, calls, automations. Chat still works.</p>
        </div>
        <Switch
          checked={settings.paused}
          onCheckedChange={(c) => {
            actions.setSetting("paused", c);
            void patchServer({ paused: c });
            toast(c ? "Ultron paused · all tools off" : "Ultron resumed", c ? "error" : "success");
          }}
          className="scale-150 data-checked:bg-danger!"
          aria-label="Pause Ultron"
        />
      </motion.div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-6">
          {/* Google Account & Incremental Scopes */}
          <GlassPanel label="OAuth" title="Google Account">
            {!authInfo?.configured ? (
              <p className="text-sm text-mist">
                Add <code className="text-ember-soft">GOOGLE_CLIENT_ID</code>, <code className="text-ember-soft">GOOGLE_CLIENT_SECRET</code>, <code className="text-ember-soft">AUTH_SECRET</code>, and <code className="text-ember-soft">ALLOWED_EMAIL</code> to <code className="text-white">.env.local</code> to enable Google Sign-In.
              </p>
            ) : authInfo.signedIn ? (
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-heading font-bold text-white">{authInfo.user?.name || "Connected"}</div>
                  <div className="font-mono text-xs text-mist">{authInfo.user?.email}</div>
                </div>
                {!authInfo.hasGmailScope && (
                  <Button onClick={() => window.location.assign("/api/auth/google-scopes?add=gmail&redirectTo=/settings")} size="sm">
                    <Mail className="size-3.5" /> Connect Gmail
                  </Button>
                )}
                {!authInfo.hasUploadScope && (
                  <Button onClick={() => window.location.assign("/api/auth/google-scopes?add=uploads&redirectTo=/settings")} size="sm" variant="secondary">
                    <Upload className="size-3.5" /> Enable uploads scope
                  </Button>
                )}
                <Button onClick={() => window.location.assign("/api/auth/signout")} size="sm" variant="destructive">
                  <LogOut className="size-3.5" /> Sign out
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-mist">Sign in with your ALLOWED_EMAIL Google account to enable live YouTube, Calendar, and Gmail.</p>
                <Button onClick={() => window.location.assign("/api/auth/google-scopes?redirectTo=/settings")}>
                  <LogIn className="size-4" /> Sign in with Google
                </Button>
              </div>
            )}
          </GlassPanel>

          {/* Integrations */}
          <GlassPanel label="Integrations" title="Connections">
            <motion.div variants={stagger(0.04)} initial="hidden" animate="show" className="grid gap-3 sm:grid-cols-2">
              {statuses.map((s) => (
                <IntegrationCard key={s.id} s={s} />
              ))}
            </motion.div>
          </GlassPanel>

          {/* Briefings & Journal (Module C) */}
          <GlassPanel label="Module C" title="Briefings & Journal" className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              {(
                [
                  ["briefingMorning", "Morning briefing", "0 1 * * * (6:30 AM IST)"],
                  ["briefingEvening", "Evening recap nudge", "0 15 * * * (8:30 PM IST)"],
                  ["briefingWeekly", "Weekly review", "30 3 * * 0 (Sun 9 AM IST)"],
                ] as const
              ).map(([k, label, sched]) => (
                <label key={k} className="flex cursor-pointer items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                  <div>
                    <div className="font-heading text-sm font-bold text-white">{label}</div>
                    <div className="font-mono text-[10px] text-mist">{sched}</div>
                  </div>
                  <Switch
                    checked={serverData ? serverData.settings[k] : true}
                    onCheckedChange={(v) => {
                      setServerData((prev) => (prev ? { ...prev, settings: { ...prev.settings, [k]: v } } : prev));
                      void patchServer({ [k]: v });
                    }}
                  />
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={async () => {
                  const res = await fetch("/api/briefings", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "morning" }),
                  });
                  const j = (await res.json()) as { text?: string };
                  if (j.text) {
                    setBriefingPreview(j.text);
                    toast("Morning briefing saved to Notes");
                  }
                }}
              >
                <Radio className="size-3.5" /> Generate morning briefing
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={async () => {
                  const res = await fetch("/api/briefings", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ action: "weekly" }),
                  });
                  const j = (await res.json()) as { text?: string };
                  if (j.text) {
                    setBriefingPreview(j.text);
                    toast("Weekly review saved to Notes");
                  }
                }}
              >
                <Sparkles className="size-3.5" /> Generate weekly review
              </Button>
            </div>
            {briefingPreview && (
              <div className="rounded-2xl border border-white/10 bg-white/5 p-3 text-sm whitespace-pre-wrap text-[#DCE5FA]">
                {briefingPreview}
              </div>
            )}
          </GlassPanel>

          {/* Action Log */}
          <GlassPanel label="Audit" title="Action log" action={<span className="hud-label text-mist">{mergedLog.length} entries</span>}>
            {mergedLog.length === 0 ? (
              <p className="py-6 text-center text-sm text-mist">No tool calls yet. Everything Ultron does shows up here.</p>
            ) : (
              <div className="max-h-[420px] overflow-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="hud-label sticky top-0 bg-[#0c1222] text-mist">
                    <tr>
                      <th className="py-2 pr-3 font-normal">Time</th>
                      <th className="py-2 pr-3 font-normal">Tool</th>
                      <th className="py-2 pr-3 font-normal">Input</th>
                      <th className="py-2 font-normal">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mergedLog.map((e) => (
                      <tr key={e.id} className="border-t border-white/5 align-top">
                        <td className="whitespace-nowrap py-2 pr-3 font-mono text-[11px] text-mist">
                          {fmtShortDate(e.createdAt)} {fmtClock(e.createdAt)}
                        </td>
                        <td className="py-2 pr-3 font-mono text-xs text-ember-soft">{e.tool}</td>
                        <td className="max-w-[240px] py-2 pr-3 font-mono text-[11px] text-[#C9D4EE]">
                          <span className="line-clamp-2 break-all">{JSON.stringify(redact(e.input))}</span>
                        </td>
                        <td className={cn("py-2 text-xs", e.ok ? "text-[#C9D4EE]" : "text-danger")}>{e.result}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassPanel>
        </div>

        {/* Right column */}
        <div className="space-y-6">
          <GlassPanel label="Behaviour" title="Toggles">
            <div className="space-y-1">
              <Toggle k="allowUploads" label="Allow uploads" hint="Shows the YouTube upload tab. Pair with 'Enable uploads scope' above." settings={settings} />
              <Toggle k="autoSpeak" label="Auto-speak replies" hint="Automatically speaks replies under 300 characters." settings={settings} />
              <Toggle k="wakeWord" label="Wake word" hint="Listen for 'Hey Ultron' while the Core tab is open." settings={settings} />
              <Toggle k="longTermMemory" label="Long-term memory" hint="Include saved memories in every chat." settings={settings} />
            </div>
          </GlassPanel>

          <GlassPanel label="Voice" title="ElevenLabs">
            <div className="space-y-4">
              <div>
                <div className="hud-label text-mist">Voice ID (from env)</div>
                <div className="mt-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 font-mono text-sm text-white">{voicePreview ?? "not set — ELEVENLABS_VOICE_ID"}</div>
              </div>
              <label className="block">
                <div className="flex justify-between">
                  <span className="hud-label text-mist">Speed</span>
                  <span className="font-mono text-xs text-white">{settings.voiceSpeed.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.7}
                  max={1.2}
                  step={0.05}
                  value={settings.voiceSpeed}
                  onChange={(e) => actions.setSetting("voiceSpeed", Number(e.target.value))}
                  className="mt-2 w-full accent-[#FF7A1A]"
                />
              </label>
              <Button variant="secondary" className="w-full" onClick={testVoice} disabled={testingVoice}>
                {testingVoice ? <Loader2 className="animate-spin" /> : <Volume2 />} Test voice
              </Button>
            </div>
          </GlassPanel>

          <GlassPanel label="Module B" title="Notifications" className="space-y-3">
            <p className="text-xs text-mist">On iPhone, open Ultron from your Home Screen icon (iOS 16.4+) before tapping Enable.</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={enablePush}>
                <Bell className="size-3.5" /> {pushSubscribed ? "Subscribed ✓" : "Enable phone notifications"}
              </Button>
              <Button size="sm" variant="secondary" onClick={sendTestPush}>
                Send test notification
              </Button>
            </div>
          </GlassPanel>

          <GlassPanel label="Modules A, F & H" title="Notes & Telegram" className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button render={<a href="/api/notes/export" />} nativeButton={false} size="sm" variant="secondary">
                <Download className="size-3.5" /> Download all notes (.md zip)
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="border border-white/15 text-white"
                disabled={reembedding}
                onClick={async () => {
                  setReembedding(true);
                  const res = await fetch("/api/notes/reembed", { method: "POST" });
                  if (res.ok) {
                    const j = (await res.json()) as { embedded: number; total: number };
                    toast(`Re-embedded ${j.embedded}/${j.total} notes`);
                  }
                  setReembedding(false);
                }}
              >
                {reembedding ? <Loader2 className="animate-spin" /> : <Sparkles className="size-3.5 text-ember" />} Re-embed notes
              </Button>
            </div>
            <label className="flex cursor-pointer items-center justify-between pt-2">
              <span className="text-xs text-white">Telegram voice replies</span>
              <Switch
                checked={serverData?.settings.telegramVoiceReplies ?? true}
                onCheckedChange={(v) => {
                  setServerData((prev) => (prev ? { ...prev, settings: { ...prev.settings, telegramVoiceReplies: v } } : prev));
                  void patchServer({ telegramVoiceReplies: v });
                }}
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-xs text-white">Telegram alerts (briefings & calls)</span>
              <Switch
                checked={serverData?.settings.telegramOutput ?? true}
                onCheckedChange={(v) => {
                  setServerData((prev) => (prev ? { ...prev, settings: { ...prev.settings, telegramOutput: v } } : prev));
                  void patchServer({ telegramOutput: v });
                }}
              />
            </label>
          </GlassPanel>

          <GlassPanel label="Module J" title="Security & Backups" className="space-y-3">
            <div className="space-y-1 text-xs text-mist">
              <div>
                <ShieldCheck className="mr-1 inline size-3.5 text-ok" /> Last backup:{" "}
                <span className="font-mono text-white">
                  {serverData?.security.lastBackupDate ? fmtShortDate(serverData.security.lastBackupDate) : "Never"}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span>Last key rotation:</span>
                <Input
                  type="date"
                  value={serverData?.security.keyRotationDate ?? ""}
                  onChange={(e) => {
                    const val = e.target.value || null;
                    setServerData((prev) => (prev ? { ...prev, security: { ...prev.security, keyRotationDate: val } } : prev));
                    void patchServer({ keyRotationDate: val });
                  }}
                  className="h-7 w-36 text-xs text-white"
                />
              </div>
              <div>
                Failed sign-in attempts:{" "}
                <span className="font-mono text-white">{serverData?.security.failedSignins?.length ?? 0}</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button render={<a href="/api/backup" />} nativeButton={false} size="sm">
                <Download className="size-3.5" /> Download backup
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 font-heading text-xs font-bold text-white hover:bg-white/20">
                <Upload className="size-3.5" /> Restore from backup
                <input
                  type="file"
                  accept=".json"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleBackupUpload(f);
                  }}
                />
              </label>
            </div>

            {restoreDryRun && (
              <div className="rounded-2xl border border-ember/50 bg-ember/10 p-3 text-xs text-white">
                <div className="font-bold text-ember">Dry-run preview:</div>
                <p className="mt-1">
                  Will restore {restoreDryRun.preview.notesCount} notes, {restoreDryRun.preview.tasksCount} tasks, and{" "}
                  {restoreDryRun.preview.memoriesCount} memories.
                </p>
                <div className="mt-2 flex gap-2">
                  <Button size="xs" onClick={confirmRestore}>
                    Confirm restore
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => setRestoreDryRun(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </GlassPanel>

          <GlassPanel label="Local data" title="Demo data">
            <p className="mb-3 text-sm text-mist">Reset local browser state (client-side settings & demo cache).</p>
            <Button
              variant="destructive"
              onClick={() => {
                actions.resetDemo();
                toast("Demo data reset", "info");
              }}
            >
              <RotateCcw /> Reset demo data
            </Button>
          </GlassPanel>
        </div>
      </div>
    </div>
  );
}

function Toggle({ k, label, hint, settings }: { k: keyof Settings; label: string; hint: string; settings: Settings }) {
  const value = Boolean(settings[k]);
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-2xl p-2.5 transition hover:bg-white/5">
      <div className="min-w-0 flex-1">
        <div className="font-heading text-sm font-bold text-white">{label}</div>
        <div className="text-xs text-mist">{hint}</div>
      </div>
      <Switch checked={value} onCheckedChange={(c) => actions.setSetting(k, c as never)} className="mt-1 data-checked:bg-ember!" />
    </label>
  );
}

function IntegrationCard({ s }: { s: ServiceStatus }) {
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [mode, setMode] = useState(s.mode);

  const test = async () => {
    setTesting(true);
    try {
      const r = await fetch(`/api/health/${s.id}`);
      const j = (await r.json()) as { mode: "live" | "demo" | "error"; message: string };
      setMode(j.mode);
      setMsg(j.message);
    } catch {
      setMode("error");
      setMsg("Network error — is the dev server running?");
    }
    setTesting(false);
  };

  return (
    <motion.div variants={pop} className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-heading font-bold text-white">{s.label}</div>
          <div className="hud-label mt-0.5 text-mist/80">Phase {s.phase}</div>
        </div>
        <ModeBadge mode={mode} />
      </div>
      <div className="mt-3 flex flex-wrap gap-1">
        {s.missing.length === 0 ? (
          <StepChip tone="green">Keys found</StepChip>
        ) : (
          s.missing.map((m) => (
            <span key={m} className="rounded-md bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-mist">
              {m}
            </span>
          ))
        )}
      </div>
      {msg && <p className="mt-2 text-xs text-[#C9D4EE]">{msg}</p>}
      <Button size="sm" variant="ghost" className="mt-3 self-start border border-white/15 text-white" onClick={test} disabled={testing}>
        {testing ? <Loader2 className="animate-spin" /> : <Activity />} Test connection
      </Button>
    </motion.div>
  );
}
