"use client";

import { motion } from "framer-motion";
import { FileText, Globe, Loader2, NotebookPen, Send, Sparkles, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { GlassPanel } from "@/components/ultron/GlassPanel";
import { PageHeader } from "@/components/ultron/PageHeader";
import { ScreenCard, Tile } from "@/components/ultron/ScreenCard";
import { ModeBadge } from "@/components/ultron/StepChip";
import { toast } from "@/components/ultron/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pop, stagger } from "@/lib/motion";
import { fmtShortDate } from "@/lib/time";
import type { DocumentItem, IntegrationMode } from "@/lib/types";
import { cn } from "@/lib/utils";

const QUICK_BUTTONS = [
  { label: "Summary", style: "summary" },
  { label: "Key dates", style: "key_dates" },
  { label: "Action items", style: "action_items" },
  { label: "Quiz me", style: "quiz" },
  { label: "Video script", style: "script" },
] as const;

interface QA {
  question: string;
  answer: string;
}

export function DocsView({
  initialDocs,
  mode,
  supabaseLive,
}: {
  initialDocs: DocumentItem[];
  mode: IntegrationMode;
  supabaseLive: boolean;
}) {
  const [docs, setDocs] = useState<DocumentItem[]>(initialDocs);
  const [selectedId, setSelectedId] = useState<string | null>(initialDocs[0]?.id ?? null);
  const [url, setUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [qa, setQa] = useState<QA[]>([]);

  const active = docs.find((d) => d.id === selectedId) ?? null;

  const uploadFile = async (file: File) => {
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    const res = await fetch("/api/documents", { method: "POST", body: form });
    const j = (await res.json()) as { document?: DocumentItem; error?: string };
    if (res.ok && j.document) {
      setDocs((prev) => [j.document!, ...prev]);
      setSelectedId(j.document.id);
      setQa([]);
      toast(`Uploaded ${j.document.name}`);
    } else {
      toast(j.error || "Upload failed", "error");
    }
    setUploading(false);
  };

  const fetchUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    setUploading(true);
    const res = await fetch("/api/documents/fetch-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: url.trim() }),
    });
    const j = (await res.json()) as { document?: DocumentItem; error?: string };
    if (res.ok && j.document) {
      setDocs((prev) => [j.document!, ...prev]);
      setSelectedId(j.document.id);
      setUrl("");
      setQa([]);
      toast(`Ingested ${j.document.name}`);
    } else {
      toast(j.error || "Could not fetch URL", "error");
    }
    setUploading(false);
  };

  const ask = async (qText: string, style?: string) => {
    if (!active) return;
    setAsking(true);
    const res = await fetch("/api/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        style ? { action: "summarise", id: active.id, style } : { action: "ask", id: active.id, question: qText },
      ),
    });
    const j = (await res.json()) as { answer?: string; error?: string };
    if (res.ok && j.answer) {
      setQa((prev) => [...prev, { question: qText, answer: j.answer! }]);
    } else {
      toast(j.error || "Question failed", "error");
    }
    setAsking(false);
  };

  const saveAnswerAsNote = async (answerText: string) => {
    if (!active) return;
    const res = await fetch("/api/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "to_note", id: active.id, answerText }),
    });
    if (res.ok) toast("Saved to Smart Notes");
  };

  return (
    <div>
      <PageHeader label="Module · Ask Your Documents" title="Docs Q&A" mode={mode} />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        <GlassPanel label={`${docs.length} documents`} title="Library" className="h-fit space-y-4">
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-white/20 bg-white/[0.03] p-5 text-center transition hover:border-ember/60">
            {uploading ? <Loader2 className="size-6 animate-spin text-ember" /> : <Upload className="size-6 text-ember" />}
            <span className="font-heading text-sm font-bold text-white">Drop PDF, TXT, MD or image</span>
            <span className="text-xs text-mist">Max 20 MB · {supabaseLive ? "Stored privately in Supabase" : "Local mode: current file in memory"}</span>
            <input
              type="file"
              accept=".pdf,.txt,.md,.png,.jpg,.jpeg"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void uploadFile(f);
              }}
            />
          </label>

          <form onSubmit={fetchUrl} className="flex gap-2">
            <Input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Paste article URL (https://…)"
              className="h-9 flex-1 text-white"
            />
            <Button type="submit" size="sm" variant="secondary" disabled={uploading}>
              <Globe className="size-3.5" /> Read
            </Button>
          </form>

          <motion.div variants={stagger(0.03)} initial="hidden" animate="show" className="space-y-2">
            {docs.map((d) => (
              <motion.div
                key={d.id}
                variants={pop}
                onClick={() => {
                  setSelectedId(d.id);
                  setQa([]);
                }}
                className={cn(
                  "group flex cursor-pointer items-center gap-3 rounded-2xl border p-3 transition",
                  d.id === selectedId ? "border-ember/60 bg-ember/10" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]",
                )}
              >
                <FileText className="size-5 shrink-0 text-ion" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-heading text-sm font-bold text-white">{d.name}</div>
                  <div className="font-mono text-[10px] text-mist">
                    {(d.sizeBytes / 1024).toFixed(1)} KB · {fmtShortDate(d.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    await fetch(`/api/documents?id=${encodeURIComponent(d.id)}`, { method: "DELETE" });
                    toast("Delete approval card created (check the bell)");
                  }}
                  aria-label={`Delete ${d.name}`}
                  className="text-mist opacity-0 transition hover:text-danger group-hover:opacity-100 max-md:opacity-100"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </motion.div>
            ))}
          </motion.div>
        </GlassPanel>

        <ScreenCard url={active ? `docs.ultron/${active.name}` : "docs.ultron"} badge={<ModeBadge mode={mode} />}>
          {!active ? (
            <div className="py-16 text-center text-sm text-[#5B6785]">Upload a PDF or paste an article link to start asking questions.</div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-heading text-xl font-bold text-ink">{active.name}</h2>
                  <p className="font-mono text-xs text-[#5B6785]">Answers cite page numbers as (p. N)</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_BUTTONS.map((b) => (
                    <Button key={b.style} size="sm" variant="secondary" className="border-line" disabled={asking} onClick={() => ask(b.label, b.style)}>
                      <Sparkles className="size-3 text-ember" /> {b.label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                {qa.length === 0 && (
                  <Tile className="text-sm text-[#5B6785]">
                    Try asking: &ldquo;What&apos;s the payment deadline?&rdquo;, &ldquo;Anything risky in this contract?&rdquo;, or click a quick button above.
                  </Tile>
                )}
                {qa.map((item, i) => (
                  <Tile key={i} className="space-y-2">
                    <div className="font-heading text-sm font-bold text-ink">{item.question}</div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#3B4560]">{item.answer}</p>
                    <Button size="xs" variant="secondary" className="border-line" onClick={() => saveAnswerAsNote(item.answer)}>
                      <NotebookPen className="size-3" /> Save as note
                    </Button>
                  </Tile>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!question.trim()) return;
                  const q = question.trim();
                  setQuestion("");
                  void ask(q);
                }}
                className="flex gap-2"
              >
                <Input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask anything about this document…"
                  className="h-10 flex-1 bg-white text-ink"
                />
                <Button type="submit" disabled={asking || !question.trim()}>
                  {asking ? <Loader2 className="animate-spin" /> : <Send className="size-4" />} Ask
                </Button>
              </form>
            </div>
          )}
        </ScreenCard>
      </div>
    </div>
  );
}
