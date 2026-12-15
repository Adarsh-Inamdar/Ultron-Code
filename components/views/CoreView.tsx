"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  CalendarClock,
  CandlestickChart,
  Clapperboard,
  Ear,
  Mail,
  Mic,
  PhoneMissed,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApprovalCard } from "@/components/ultron/ApprovalCard";
import { Caption } from "@/components/ultron/Caption";
import { ModeBadge } from "@/components/ultron/StepChip";
import { toast } from "@/components/ultron/Toast";
import { UltronCore, type CoreState } from "@/components/ultron/UltronCore";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { pop, stagger } from "@/lib/motion";
import { actions, setState, useUltron } from "@/lib/store";
import { fmtRelative } from "@/lib/time";
import type { ApprovalRequest, IntegrationMode } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  createSpeechRecognition,
  isWebSpeechSupported,
  stripWakePhrase,
  transcribeRecordedBlob,
  useUltronVoice,
  useVoiceRecorder,
} from "@/lib/voice";

export interface TodayData {
  mode: IntegrationMode;
  nextMeeting?: { title: string; time: string; start: string; attendees?: string[] };
  preMeetingBrief?: { title: string; time: string; attendees: string[]; relatedNoteTitle?: string };
  scheduledVideo?: { title: string; time: string };
  missedCalls: number;
  topMove?: { ticker: string; pct: number };
  subscribers: number;
  views28: number;
  inboxUnread: number;
  inboxTopSubject?: string;
  todayBriefing?: { id: string; text: string; played: boolean } | null;
}

const CHIPS = ["Aaj ka briefing", "Channel analytics", "Next meeting", "Watchlist update", "Video idea do"];

interface Turn {
  role: "you" | "ultron";
  text: string;
}

export function CoreView({ today }: { today: TodayData }) {
  const settings = useUltron((s) => s.settings);
  const approvals = useUltron((s) => s.approvals);
  const pending = approvals.filter((a) => a.status === "pending").length;

  const [core, setCore] = useState<CoreState>("idle");
  const [you, setYou] = useState("");
  const [reply, setReply] = useState("");
  const [history, setHistory] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [liveApprovals, setLiveApprovals] = useState<ApprovalRequest[]>([]);
  const [briefingPlayed, setBriefingPlayed] = useState(Boolean(today.todayBriefing?.played));

  const voice = useUltronVoice();
  const recorder = useVoiceRecorder();
  const micRecRef = useRef<ReturnType<typeof createSpeechRecognition>>(null);
  const wakeRecRef = useRef<ReturnType<typeof createSpeechRecognition>>(null);
  const coreRef = useRef<CoreState>("idle");
  useEffect(() => {
    coreRef.current = core;
  }, [core]);

  const speakText = useCallback(
    async (spoken: string) => {
      if (!spoken.trim() || settings.muted) return;
      setCore("speaking");
      const res = await voice.speak(spoken, settings.voiceSpeed);
      if (res.played) {
        setCore("idle");
      } else if (res.error && !res.demo) {
        toast(res.error, "error");
        setCore("idle");
      } else if (res.durationMs > 0) {
        window.setTimeout(() => setCore((c) => (c === "speaking" ? "idle" : c)), res.durationMs);
      } else {
        setCore("idle");
      }
    },
    [settings.muted, settings.voiceSpeed, voice],
  );

  const send = useCallback(
    async (raw: string) => {
      const msg = raw.trim();
      if (!msg || coreRef.current === "thinking") return;
      voice.unlock();
      voice.stopSpeaking();
      setText("");
      setYou(msg);
      setReply("");
      setCore("thinking");

      const nextHistory = [...history, { role: "you" as const, text: msg }];
      setHistory(nextHistory);

      if (settings.paused) {
        const pausedReply = "Ultron paused hai. Settings mein jaake Pause switch off karo, phir main kaam shuru karta hoon.";
        setReply(pausedReply);
        setHistory((h) => [...h, { role: "ultron", text: pausedReply }]);
        setCore("idle");
        return;
      }

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: msg,
            history: history.slice(-10).map((t) => ({ role: t.role === "you" ? "user" : "assistant", text: t.text })),
            longTermMemory: settings.longTermMemory,
          }),
        });

        if (!res.ok || !res.body) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          toast(errJson.error || `Chat failed (${res.status})`, "error");
          setCore("idle");
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let streamed = "";
        let finalReply = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            const ev = JSON.parse(line) as {
              type: string;
              text?: string;
              reply?: string;
              message?: string;
              approvals?: ApprovalRequest[];
            };
            if (ev.type === "delta" && ev.text) {
              streamed += ev.text;
              setReply(streamed);
            } else if (ev.type === "error") {
              toast(ev.message || "Chat error", "error");
              setCore("idle");
              return;
            } else if (ev.type === "done") {
              finalReply = ev.reply || streamed;
              if (ev.approvals?.length) {
                setLiveApprovals((prev) => [...ev.approvals!, ...prev]);
                setState((s) => ({ ...s, approvals: [...ev.approvals!, ...s.approvals] }));
              }
            }
          }
        }

        const answer = finalReply || streamed || "Done.";
        setReply(answer);
        setHistory((h) => [...h, { role: "ultron", text: answer }]);

        // Speak automatically only for short replies (< 300 chars) to conserve ElevenLabs credits
        if (!settings.muted && settings.autoSpeak && answer.length <= 300) {
          await speakText(answer);
        } else {
          setCore("idle");
        }
      } catch {
        toast("Network error reaching Ultron brain", "error");
        setCore("idle");
      }
    },
    [history, settings.autoSpeak, settings.longTermMemory, settings.muted, settings.paused, speakText, voice],
  );

  // Continuous "Hey Ultron" wake word listener when toggled ON
  useEffect(() => {
    if (!settings.wakeWord || !isWebSpeechSupported()) {
      wakeRecRef.current?.stop();
      wakeRecRef.current = null;
      return;
    }

    let cancelled = false;
    const startWake = () => {
      if (cancelled || coreRef.current === "speaking" || coreRef.current === "listening") return;
      const rec = createSpeechRecognition({
        continuous: true,
        onTranscript(transcript, isFinal) {
          if (!isFinal) return;
          const { matched, command } = stripWakePhrase(transcript);
          if (matched) {
            if (command) {
              void send(command);
            } else {
              setCore("listening");
              toast("Yes Boss? Listening…", "info", 1800);
            }
          }
        },
        onEnd() {
          if (!cancelled && settings.wakeWord) {
            window.setTimeout(startWake, 450);
          }
        },
      });
      wakeRecRef.current = rec;
      try {
        rec?.start();
      } catch {
        /* already started */
      }
    };

    startWake();
    return () => {
      cancelled = true;
      wakeRecRef.current?.stop();
      wakeRecRef.current = null;
    };
  }, [settings.wakeWord, send]);

  const startRecorderFallback = async () => {
    try {
      const stream = await recorder.start();
      await voice.startMicMeter(stream);
      setCore("listening");
      toast("Recording… tap mic again to send", "info", 2200);
    } catch {
      voice.stopMicMeter();
      setCore("idle");
      toast("Allow microphone permission in your browser address bar", "error");
    }
  };

  const onMic = async () => {
    voice.unlock();
    if (core === "listening") {
      micRecRef.current?.stop();
      micRecRef.current = null;
      voice.stopMicMeter();
      if (recorder.recording) {
        const blob = await recorder.stop();
        if (blob && blob.size > 0) {
          setCore("thinking");
          const stt = await transcribeRecordedBlob(blob);
          if (stt.text) {
            await send(stt.text);
            return;
          }
          if (stt.error) {
            toast(stt.error, stt.status === 503 ? "info" : "error");
          } else {
            toast("Could not hear anything — try again", "info");
          }
        }
      }
      setCore("idle");
      return;
    }

    setCore("listening");

    if (isWebSpeechSupported()) {
      let sent = false;
      const rec = createSpeechRecognition({
        continuous: false,
        onTranscript(t, isFinal) {
          setText(t);
          if (isFinal && t && !sent) {
            sent = true;
            rec?.stop();
            void send(t);
          }
        },
        onError(err) {
          micRecRef.current = null;
          if (err === "not-allowed") {
            setCore("idle");
            toast("Allow microphone permission in Chrome address bar", "error");
          } else if (err === "network" || err === "service-not-allowed" || err === "audio-capture") {
            // Seamlessly fall back to MediaRecorder + ElevenLabs STT
            void startRecorderFallback();
          } else if (err === "no-speech") {
            setCore("idle");
            toast("No speech detected — tap the mic and speak clearly", "info");
          } else {
            setCore("idle");
            toast(`Mic error (${err})`, "error");
          }
        },
        onEnd() {
          if (!recorder.recording) {
            setCore((c) => (c === "listening" ? "idle" : c));
          }
        },
      });
      micRecRef.current = rec;
      try {
        rec?.start();
      } catch {
        await startRecorderFallback();
      }
    } else {
      await startRecorderFallback();
    }
  };

  const playBriefingCard = async () => {
    if (!today.todayBriefing) return;
    voice.unlock();
    setReply(today.todayBriefing.text);
    setBriefingPlayed(true);
    fetch("/api/briefings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "mark_played" }),
    }).catch(() => {});
    await speakText(today.todayBriefing.text);
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex flex-col items-center">
        {/* Top briefing / pre-meeting alert cards */}
        <div className="mb-2 flex w-full max-w-2xl flex-col gap-2">
          {today.todayBriefing && !briefingPlayed && (
            <div className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl! border-ember/40! px-4 py-2.5">
              <div className="flex items-center gap-2 text-sm text-white">
                <Sparkles className="size-4 text-ember" />
                <span className="font-heading font-bold">☀️ Today&apos;s morning briefing is ready</span>
              </div>
              <Button size="sm" onClick={playBriefingCard}>
                <Play className="size-3.5" /> Play briefing
              </Button>
            </div>
          )}
          {today.preMeetingBrief && (
            <div className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl! border-ion/40! px-4 py-2.5 text-xs text-[#DCE5FA]">
              <span>
                <b className="text-ion">Starting soon ({today.preMeetingBrief.time}):</b> {today.preMeetingBrief.title}
                {today.preMeetingBrief.attendees.length > 0 && ` · with ${today.preMeetingBrief.attendees.join(", ")}`}
                {today.preMeetingBrief.relatedNoteTitle && ` · Related note: "${today.preMeetingBrief.relatedNoteTitle}"`}
              </span>
              <Link href="/meetings" className="font-mono text-[11px] text-ember hover:underline">
                Open →
              </Link>
            </div>
          )}
        </div>

        {/* Orb */}
        <div className="relative mt-1 flex w-full justify-center">
          <div className="absolute left-0 top-2 hidden sm:block">
            <ModeBadge mode={today.mode} />
          </div>
          <motion.div
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1, transition: { type: "spring", stiffness: 140, damping: 18 } }}
            className="aspect-square w-[min(78vw,420px)]"
          >
            <UltronCore state={core} size="100%" getLevel={voice.getLevel} />
          </motion.div>
          <div className="hud-label absolute bottom-1 left-1/2 -translate-x-1/2 text-ion">
            {core === "idle"
              ? settings.wakeWord
                ? "Listening for 'Hey Ultron'"
                : "Standing by"
              : core === "listening"
                ? "Listening…"
                : core === "thinking"
                  ? "Processing"
                  : "Speaking"}
          </div>
        </div>

        <Caption you={you} reply={reply} thinking={core === "thinking"} className="mt-4 min-h-[76px]" />

        {reply && core !== "speaking" && (
          <button
            type="button"
            onClick={() => {
              voice.unlock();
              void speakText(reply);
            }}
            className="mt-1 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1 font-mono text-[11px] text-mist transition hover:border-ember/50 hover:text-white"
          >
            <Play className="size-3 text-ember" /> Play reply
          </button>
        )}

        {/* Inline approval cards created during chat */}
        {liveApprovals.filter((a) => a.status === "pending").length > 0 && (
          <div className="mt-4 w-full max-w-2xl space-y-2">
            {liveApprovals
              .filter((a) => a.status === "pending")
              .map((a) => (
                <ApprovalCard
                  key={a.id}
                  approval={a}
                  onDecided={(status) =>
                    setLiveApprovals((prev) => prev.map((x) => (x.id === a.id ? { ...x, status } : x)))
                  }
                />
              ))}
          </div>
        )}

        {/* Controls */}
        <div className="mt-5 flex w-full max-w-2xl flex-col gap-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(text);
            }}
            className="glass flex items-center gap-2 rounded-full! p-1.5 pl-2"
          >
            <button
              type="button"
              onClick={onMic}
              aria-label={core === "listening" ? "Stop listening" : "Start listening"}
              className={cn(
                "grid size-11 shrink-0 place-items-center rounded-full transition",
                core === "listening"
                  ? "bg-ion text-ink shadow-[0_0_24px_#3CC8FF]"
                  : "bg-[linear-gradient(135deg,#FF7A1A,#FFB067)] text-ink shadow-[0_0_20px_rgba(255,122,26,.5)]",
              )}
            >
              <Mic className="size-5" />
            </button>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Ultron se kuch bhi pucho…"
              aria-label="Type a command"
              className="min-w-0 flex-1 bg-transparent px-2 font-heading text-[15px] text-white outline-none placeholder:text-mist/70"
            />
            <button
              type="button"
              onClick={() => {
                if (!settings.muted) voice.stopSpeaking();
                actions.setSetting("muted", !settings.muted);
              }}
              aria-label={settings.muted ? "Unmute voice" : "Mute voice"}
              className="grid size-10 shrink-0 place-items-center rounded-full text-mist transition hover:bg-white/10 hover:text-white"
            >
              {settings.muted ? <VolumeX className="size-[18px]" /> : <Volume2 className="size-[18px]" />}
            </button>
            <button
              type="submit"
              aria-label="Send"
              className="grid size-10 shrink-0 place-items-center rounded-full bg-white text-ink transition hover:bg-white/90 disabled:opacity-40"
              disabled={!text.trim()}
            >
              <Send className="size-4" />
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3 px-1">
            <label className="flex cursor-pointer items-center gap-2.5">
              <Switch
                checked={settings.wakeWord}
                onCheckedChange={(v) => actions.setSetting("wakeWord", v)}
                aria-label="Hey Ultron wake word"
              />
              <span className="flex items-center gap-1.5 font-heading text-sm text-white">
                <Ear className={cn("size-4", settings.wakeWord ? "text-ok" : "text-ion")} /> “Hey Ultron”
              </span>
              <span className="hud-label text-mist/70">
                {settings.wakeWord
                  ? isWebSpeechSupported()
                    ? "Listening while tab is open"
                    : "Use Chrome for wake word"
                  : "Off · not listening"}
              </span>
            </label>
          </div>

          <motion.div variants={stagger(0.05, 0.2)} initial="hidden" animate="show" className="flex flex-wrap justify-center gap-2">
            {CHIPS.map((c) => (
              <motion.button
                key={c}
                variants={pop}
                onClick={() => void send(c)}
                className="rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 font-heading text-[13px] font-medium text-white transition hover:border-ember/60 hover:bg-ember/10 hover:text-ember-soft"
              >
                {c}
              </motion.button>
            ))}
          </motion.div>
        </div>
      </div>

      {/* Conversation log */}
      <div className="glass hidden max-h-[620px] flex-col p-4 xl:flex">
        <div className="hud-label mb-3 text-mist">Conversation</div>
        <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-1">
          {history.length === 0 && <p className="mt-10 text-center text-sm text-mist">Try a quick action, speak, or type a command.</p>}
          <AnimatePresence initial={false}>
            {history.map((t, i) => (
              <motion.div
                key={i}
                variants={pop}
                initial="hidden"
                animate="show"
                className={cn(
                  "max-w-[90%] rounded-2xl px-3 py-2 text-sm leading-relaxed",
                  t.role === "you" ? "self-end bg-white text-ink" : "self-start border border-white/10 bg-white/5 text-[#DCE5FA]",
                )}
              >
                {t.text}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>

      {/* Today strip */}
      <div className="xl:col-span-2">
        <div className="hud-label mb-3 text-mist">Today</div>
        <motion.div
          variants={stagger(0.06, 0.3)}
          initial="hidden"
          animate="show"
          className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 scrollbar-none sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-6"
        >
          <TodayCard
            href="/meetings"
            icon={<CalendarClock />}
            label="Next meeting"
            value={today.nextMeeting?.time ?? "—"}
            sub={today.nextMeeting ? `${today.nextMeeting.title} · ${fmtRelative(today.nextMeeting.start)}` : "Calendar clear"}
          />
          <TodayCard
            href="/youtube"
            icon={<Clapperboard />}
            label="Scheduled video"
            value={today.scheduledVideo?.time ?? "—"}
            sub={today.scheduledVideo?.title ?? "Nothing scheduled"}
          />
          <TodayCard href="/mail" icon={<Mail />} label="Inbox" value={String(today.inboxUnread)} sub={today.inboxTopSubject || "Unread mail"} />
          <TodayCard href="/calls" icon={<PhoneMissed />} label="Missed calls" value={String(today.missedCalls)} sub="Ultron took messages" />
          <TodayCard
            href="/stocks"
            icon={<CandlestickChart />}
            label="Top stock move"
            value={today.topMove ? `${today.topMove.pct >= 0 ? "+" : ""}${today.topMove.pct.toFixed(2)}%` : "—"}
            valueClass={today.topMove && today.topMove.pct < 0 ? "text-danger" : "text-ok"}
            sub={today.topMove?.ticker ?? ""}
          />
          <TodayCard
            href="#approvals"
            icon={<ShieldAlert />}
            label="Approvals"
            value={String(pending)}
            sub={pending ? "Tap the bell to review" : "All clear"}
            accent={pending > 0}
          />
        </motion.div>
      </div>
    </div>
  );
}

function TodayCard({
  href,
  icon,
  label,
  value,
  sub,
  valueClass,
  accent,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  value: string;
  sub: string;
  valueClass?: string;
  accent?: boolean;
}) {
  const body = (
    <>
      <div className="flex items-center justify-between">
        <span className="hud-label text-[#5B6785]">{label}</span>
        <span className={cn("grid size-8 place-items-center rounded-xl bg-paper text-ink [&_svg]:size-4", accent && "bg-ember text-ink")}>{icon}</span>
      </div>
      <div className={cn("mt-2 font-heading text-2xl font-bold text-ink", valueClass)}>{value}</div>
      <div className="mt-0.5 line-clamp-2 text-xs text-[#5B6785]">{sub}</div>
    </>
  );
  const cls = "screen-card light-scope block min-w-[210px] snap-start rounded-[22px]! p-4 transition hover:-translate-y-0.5";
  return (
    <motion.div variants={pop}>
      {href.startsWith("/") ? (
        <Link href={href} className={cls}>
          {body}
        </Link>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </motion.div>
  );
}
