"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionAlternative {
  transcript: string;
}
interface SpeechRecognitionResult {
  isFinal: boolean;
  0: SpeechRecognitionAlternative;
}
interface SpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResult>;
}
interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEvent) => void) | null;
  onerror: ((e: Event & { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
  }
}

export const WAKE_PHRASES = ["hey ultron", "hey altron", "hey ultra", "he ultron"];

export function stripWakePhrase(transcript: string): { matched: boolean; command: string } {
  const lower = transcript.toLowerCase().trim();
  for (const p of WAKE_PHRASES) {
    const idx = lower.indexOf(p);
    if (idx !== -1) {
      const after = transcript.slice(idx + p.length).replace(/^[\s,.:!?-]+/, "").trim();
      return { matched: true, command: after };
    }
  }
  return { matched: false, command: transcript.trim() };
}

/** Browser Web Speech TTS fallback when ElevenLabs is in demo mode or unavailable. */
function speakWithBrowserFallback(text: string, speed = 1): Promise<boolean> {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = Math.max(0.7, Math.min(1.3, speed));
      u.onend = () => resolve(true);
      u.onerror = () => resolve(false);
      window.speechSynthesis.speak(u);
    } catch {
      resolve(false);
    }
  });
}

/** Plays ElevenLabs TTS via /api/tts with Web Audio decoding + browser TTS fallback. */
export function useUltronVoice() {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const dataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeUrlRef = useRef<string | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const micDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const ownsMicStreamRef = useRef(false);

  /** Call synchronously inside a click/submit handler so AudioContext unlocks before async fetches. */
  const unlock = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = audioCtxRef.current ?? new Ctx();
      audioCtxRef.current = ctx;
      if (ctx.state === "suspended") {
        void ctx.resume();
      }
    } catch {
      /* ignore if AudioContext unavailable */
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch {
        /* already stopped */
      }
      activeSourceRef.current = null;
    }
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if (activeUrlRef.current) {
      URL.revokeObjectURL(activeUrlRef.current);
      activeUrlRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    analyserRef.current = null;
  }, []);

  const stopMicMeter = useCallback(() => {
    if (ownsMicStreamRef.current) {
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
    }
    micStreamRef.current = null;
    ownsMicStreamRef.current = false;
    micAnalyserRef.current = null;
  }, []);

  const startMicMeter = useCallback(async (existingStream?: MediaStream) => {
    try {
      const stream = existingStream ?? (await navigator.mediaDevices.getUserMedia({ audio: true }));
      micStreamRef.current = stream;
      ownsMicStreamRef.current = !existingStream;
      const ctx = audioCtxRef.current ?? new AudioContext();
      audioCtxRef.current = ctx;
      if (ctx.state === "suspended") await ctx.resume();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      src.connect(analyser);
      micAnalyserRef.current = analyser;
      micDataRef.current = new Uint8Array(analyser.frequencyBinCount);
    } catch {
      /* fallback to synthetic meter if mic analyser blocked */
    }
  }, []);

  useEffect(() => () => {
    stopSpeaking();
    stopMicMeter();
  }, [stopSpeaking, stopMicMeter]);

  const getLevel = useCallback((): number => {
    const active = analyserRef.current ?? micAnalyserRef.current;
    const buf = analyserRef.current ? dataRef.current : micDataRef.current;
    if (!active || !buf) return 0;
    active.getByteFrequencyData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i];
    return Math.min(1, sum / (buf.length * 140));
  }, []);

  const speak = useCallback(
    async (
      text: string,
      speed = 1,
    ): Promise<{ played: boolean; demo?: boolean; durationMs: number; error?: string }> => {
      stopSpeaking();
      const clean = text.replace(/[*~`#]/g, "").trim();
      if (!clean) return { played: false, durationMs: 0 };
      const approxMs = Math.min(8000, clean.split(/\s+/).length * 80 + 500);

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: clean, speed }),
        });

        if (!res.ok) {
          const j = (await res.json().catch(() => ({}))) as { error?: string };
          const isDemo = res.status === 503;
          // In DEMO mode (no ElevenLabs keys), speak using browser TTS automatically
          if (isDemo) {
            const spoke = await speakWithBrowserFallback(clean, speed);
            if (spoke) return { played: true, demo: true, durationMs: 0 };
          }
          return { played: false, demo: isDemo, durationMs: approxMs, error: j.error };
        }

        const rawBuf = await res.arrayBuffer();
        if (rawBuf.byteLength === 0) {
          return { played: false, durationMs: approxMs, error: "ElevenLabs returned empty audio." };
        }

        // Prefer Web Audio BufferSource (works reliably after async fetch when unlocked)
        try {
          const ctx = audioCtxRef.current ?? new AudioContext();
          audioCtxRef.current = ctx;
          if (ctx.state === "suspended") await ctx.resume();

          if (ctx.state === "running") {
            const decoded = await ctx.decodeAudioData(rawBuf.slice(0));
            const source = ctx.createBufferSource();
            source.buffer = decoded;
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            analyser.connect(ctx.destination);
            analyserRef.current = analyser;
            dataRef.current = new Uint8Array(analyser.frequencyBinCount);
            activeSourceRef.current = source;

            await new Promise<void>((resolve) => {
              source.onended = () => resolve();
              source.start(0);
            });
            stopSpeaking();
            return { played: true, durationMs: 0 };
          }
        } catch {
          /* fall through to HTMLAudioElement playback */
        }

        // Fallback: plain HTMLAudioElement (doesn't silence audio if AudioContext stays suspended)
        const blob = new Blob([rawBuf], { type: "audio/mpeg" });
        const url = URL.createObjectURL(blob);
        activeUrlRef.current = url;
        const audio = new Audio(url);
        activeAudioRef.current = audio;

        const playErr = await new Promise<string | null>((resolve) => {
          audio.onended = () => resolve(null);
          audio.onerror = () => resolve("Browser could not decode TTS audio.");
          audio.play().catch((err: unknown) => {
            resolve(err instanceof Error ? err.message : "Browser blocked audio autoplay. Tap Play reply.");
          });
        });

        stopSpeaking();
        if (playErr) {
          return { played: false, durationMs: approxMs, error: playErr };
        }
        return { played: true, durationMs: 0 };
      } catch (err) {
        return {
          played: false,
          durationMs: approxMs,
          error: err instanceof Error ? err.message : "Audio playback failed",
        };
      }
    },
    [stopSpeaking],
  );

  return { speak, stopSpeaking, unlock, startMicMeter, stopMicMeter, getLevel };
}

export function isWebSpeechSupported(): boolean {
  return typeof window !== "undefined" && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function createSpeechRecognition(opts: {
  continuous?: boolean;
  onTranscript: (text: string, isFinal: boolean) => void;
  onError?: (err: string) => void;
  onEnd?: () => void;
}): SpeechRecognitionInstance | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = "en-IN";
  rec.continuous = Boolean(opts.continuous);
  rec.interimResults = true;
  rec.onresult = (e) => {
    let full = "";
    let hasFinal = false;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      full += e.results[i][0].transcript;
      if (e.results[i].isFinal) hasFinal = true;
    }
    opts.onTranscript(full.trim(), hasFinal);
  };
  rec.onerror = (e) => opts.onError?.(e.error || "speech_error");
  rec.onend = () => opts.onEnd?.();
  return rec;
}

function pickSupportedAudioMime(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return candidates.find((t) => MediaRecorder.isTypeSupported(t));
}

/** Uploads a recorded audio Blob to /api/stt with an accurate extension matching its MIME type. */
export async function transcribeRecordedBlob(blob: Blob): Promise<{ text?: string; error?: string; status?: number }> {
  const mime = (blob.type || "audio/webm").toLowerCase();
  const ext = mime.includes("mp4") || mime.includes("m4a") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
  const form = new FormData();
  form.append("audio", blob, `voice.${ext}`);
  try {
    const res = await fetch("/api/stt", { method: "POST", body: form });
    const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
    if (!res.ok) {
      return { error: data.error || `Voice transcription failed (${res.status})`, status: res.status };
    }
    return { text: data.text?.trim() };
  } catch {
    return { error: "Network error during voice transcription." };
  }
}

/** Records up to 5 minutes via MediaRecorder and transcribes via /api/stt (or Web Speech fallback). */
export function useVoiceRecorder() {
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const maxTimerRef = useRef<number | null>(null);

  const stop = useCallback((): Promise<Blob | null> => {
    return new Promise((resolve) => {
      if (maxTimerRef.current) {
        clearTimeout(maxTimerRef.current);
        maxTimerRef.current = null;
      }
      const rec = recorderRef.current;
      if (!rec || rec.state === "inactive") {
        setRecording(false);
        resolve(null);
        return;
      }
      rec.onstop = () => {
        const mime = rec.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setRecording(false);
        resolve(blob);
      };
      rec.stop();
    });
  }, []);

  const start = useCallback(async (onAutoStop?: (blob: Blob) => void): Promise<MediaStream> => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    streamRef.current = stream;
    chunksRef.current = [];
    const mimeType = pickSupportedAudioMime();
    const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    recorderRef.current = rec;
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    rec.start(500);
    setRecording(true);
    // Max 5 minutes per voice note
    maxTimerRef.current = window.setTimeout(async () => {
      const b = await stop();
      if (b && onAutoStop) onAutoStop(b);
    }, 5 * 60 * 1000);
    return stream;
  }, [stop]);

  return { recording, start, stop };
}
