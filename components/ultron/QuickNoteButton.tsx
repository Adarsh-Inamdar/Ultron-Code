"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Mic, Plus, Square, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { popSpring } from "@/lib/motion";
import { createSpeechRecognition, isWebSpeechSupported, transcribeRecordedBlob, useVoiceRecorder } from "@/lib/voice";
import { toast } from "./Toast";

export function QuickNoteButton() {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [listeningLive, setListeningLive] = useState(false);
  const recorder = useVoiceRecorder();
  const recRef = useRef<ReturnType<typeof createSpeechRecognition>>(null);

  const startVoice = async () => {
    try {
      // Try MediaRecorder + ElevenLabs STT first; also run Web Speech live preview if supported
      if (isWebSpeechSupported()) {
        const rec = createSpeechRecognition({
          continuous: true,
          onTranscript(text, isFinal) {
            if (isFinal && text) {
              setBody((prev) => (prev ? `${prev} ${text}` : text));
            }
          },
        });
        recRef.current = rec;
        rec?.start();
        setListeningLive(true);
      }
      await recorder.start(async (blob) => {
        const stt = await transcribeRecordedBlob(blob);
        if (stt.text) setBody(stt.text);
        else if (stt.error && stt.status !== 503) toast(stt.error, "error");
      });
    } catch {
      toast("Allow microphone permission to record a voice note", "error");
    }
  };

  const stopVoice = async () => {
    recRef.current?.stop();
    recRef.current = null;
    setListeningLive(false);
    const blob = await recorder.stop();
    if (blob && blob.size > 0) {
      const stt = await transcribeRecordedBlob(blob);
      if (stt.text) setBody(stt.text);
      else if (stt.error && stt.status !== 503) toast(stt.error, "error");
    }
  };

  const save = async () => {
    if (!body.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          body: body.trim(),
          source: recorder.recording || listeningLive ? "voice" : "manual",
        }),
      });
      if (!res.ok) throw new Error();
      setBody("");
      setOpen(false);
      toast("Note saved · enriching in background");
    } catch {
      toast("Failed to save note", "error");
    }
    setSaving(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Quick capture note"
        className="fixed bottom-24 right-4 z-40 flex items-center gap-1.5 rounded-full bg-[linear-gradient(90deg,#FF7A1A,#FFB067)] px-4 py-2.5 font-heading text-sm font-bold text-ink shadow-[0_8px_30px_rgba(255,122,26,.45)] transition hover:scale-105 md:bottom-6 md:right-6"
      >
        <Plus className="size-4" /> Note
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0, transition: popSpring }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="glass w-full max-w-lg bg-[rgba(10,14,26,.96)]! p-5"
            >
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <div className="hud-label text-ember">Quick Capture</div>
                  <h3 className="font-heading text-lg font-bold text-white">New Smart Note</h3>
                </div>
                <button onClick={() => setOpen(false)} aria-label="Close" className="text-mist hover:text-white">
                  <X className="size-5" />
                </button>
              </div>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Type or record a thought… Gemini will auto-title, tag, and summarise it."
                className="min-h-32 text-white"
                autoFocus
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant={recorder.recording ? "destructive" : "secondary"}
                  onClick={recorder.recording ? stopVoice : startVoice}
                >
                  {recorder.recording ? <Square className="size-4" /> : <Mic className="size-4" />}
                  {recorder.recording ? "Stop recording" : "Voice note"}
                </Button>
                <span className="text-xs text-mist">{recorder.recording ? "Recording (max 5m)…" : "Auto-tags in background"}</span>
                <Button className="ml-auto" onClick={save} disabled={saving || !body.trim()}>
                  {saving ? <Loader2 className="animate-spin" /> : "Save note"}
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
