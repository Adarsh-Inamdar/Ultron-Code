"use client";

import { motion } from "framer-motion";
import { CheckSquare, ExternalLink, FilePlus2, Loader2, Mail, NotebookPen, Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { GlassPanel } from "@/components/ultron/GlassPanel";
import { PageHeader } from "@/components/ultron/PageHeader";
import { ScreenCard, Tile } from "@/components/ultron/ScreenCard";
import { ModeBadge, StepChip } from "@/components/ultron/StepChip";
import { toast } from "@/components/ultron/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { pop, stagger } from "@/lib/motion";
import { fmtRelative } from "@/lib/time";
import type { IntegrationMode, MailThreadDetail, MailThreadSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

const CATEGORIES = ["All", "Important", "Brand deals", "Needs reply", "Newsletters"] as const;
const TONES = ["friendly", "formal", "short", "negotiate"] as const;

export function MailView({
  initialThreads,
  mode,
  needsConnect,
}: {
  initialThreads: MailThreadSummary[];
  mode: IntegrationMode;
  needsConnect?: boolean;
}) {
  const [threads, setThreads] = useState<MailThreadSummary[]>(initialThreads);
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<MailThreadDetail | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);

  const [tone, setTone] = useState<(typeof TONES)[number]>("friendly");
  const [instructions, setInstructions] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [draftPreview, setDraftPreview] = useState<{ preview: string; gmailUrl: string } | null>(null);

  const shown = category === "All" ? threads : threads.filter((t) => t.category === category);

  const openThread = async (threadId: string) => {
    setLoadingThread(true);
    setDraftPreview(null);
    const res = await fetch(`/api/gmail?threadId=${encodeURIComponent(threadId)}`);
    if (res.ok) {
      const j = (await res.json()) as { thread: MailThreadDetail };
      setSelected(j.thread);
    }
    setLoadingThread(false);
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = query.trim() ? `/api/gmail?q=${encodeURIComponent(query.trim())}` : "/api/gmail";
    const res = await fetch(url);
    if (res.ok) {
      const j = (await res.json()) as { threads: MailThreadSummary[] };
      setThreads(j.threads);
    }
  };

  const createDraft = async () => {
    if (!selected) return;
    setDrafting(true);
    const res = await fetch("/api/gmail", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "draft_reply",
        threadId: selected.threadId,
        instructions: instructions.trim() || "Write a polite, clear reply.",
        tone,
      }),
    });
    if (res.ok) {
      const j = (await res.json()) as { preview: string; gmailUrl: string };
      setDraftPreview(j);
      toast("Saved to Gmail Drafts ✓");
    } else {
      toast("Could not save draft", "error");
    }
    setDrafting(false);
  };

  return (
    <div>
      <PageHeader
        label="Module · Gmail (Drafts Only)"
        title="Inbox Assistant"
        mode={mode}
        action={
          needsConnect ? (
            <Button render={<Link href="/settings" />} nativeButton={false}>
              <Mail className="size-4" /> Connect Gmail in Settings
            </Button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[400px_minmax(0,1fr)]">
        <GlassPanel label={`${shown.length} threads`} title="Inbox" className="h-fit space-y-3">
          <form onSubmit={search} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-mist" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search mail (from:riya, brand)…"
                className="h-9 pl-9 text-white"
              />
            </div>
            <Button type="submit" size="sm" variant="secondary">
              Go
            </Button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                onClick={() => setCategory(c)}
                className={cn(
                  "rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider",
                  category === c ? "border-ember bg-ember/20 text-ember-soft" : "border-white/15 text-mist hover:text-white",
                )}
              >
                {c}
              </button>
            ))}
          </div>

          <motion.div variants={stagger(0.03)} initial="hidden" animate="show" className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
            {shown.map((t) => (
              <motion.button
                key={t.threadId}
                variants={pop}
                type="button"
                onClick={() => openThread(t.threadId)}
                className={cn(
                  "w-full rounded-2xl border p-3 text-left transition",
                  selected?.threadId === t.threadId ? "border-ember/60 bg-ember/10" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-heading text-xs font-bold text-ion">{t.from.split("<")[0].trim()}</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] uppercase text-ember-soft">{t.category}</span>
                </div>
                <div className="mt-1 line-clamp-1 font-heading text-sm font-bold text-white">{t.subject}</div>
                <p className="mt-0.5 line-clamp-2 text-xs text-mist">{t.snippet}</p>
                <div className="mt-1 font-mono text-[10px] text-mist/70">{fmtRelative(t.date)}</div>
              </motion.button>
            ))}
            {shown.length === 0 && <p className="py-6 text-center text-sm text-mist">No emails in this view.</p>}
          </motion.div>
        </GlassPanel>

        <ScreenCard url="mail.google.com/drafts-only" badge={<ModeBadge mode={mode} />}>
          {loadingThread ? (
            <div className="grid h-64 place-items-center text-[#5B6785]">
              <Loader2 className="size-6 animate-spin text-ember" />
            </div>
          ) : !selected ? (
            <div className="py-16 text-center text-sm text-[#5B6785]">
              Select an email thread to view its AI summary and draft a reply. Ultron never sends emails directly — you review and send in Gmail.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-heading text-xl font-bold text-ink">{selected.subject}</h2>
                  <p className="font-mono text-xs text-[#5B6785]">{selected.messages.length} message(s) shown</p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="border-line"
                    onClick={async () => {
                      await fetch("/api/gmail", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "to_task", threadId: selected.threadId }),
                      });
                      toast("Email added to Tasks");
                    }}
                  >
                    <CheckSquare className="size-3.5" /> Make task
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="border-line"
                    onClick={async () => {
                      await fetch("/api/gmail", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ action: "to_note", threadId: selected.threadId }),
                      });
                      toast("Saved to Smart Notes");
                    }}
                  >
                    <NotebookPen className="size-3.5" /> Save note
                  </Button>
                </div>
              </div>

              {selected.aiSummary && (
                <Tile className="border-ember/40 bg-[#FFF6EE]">
                  <div className="hud-label mb-1 flex items-center gap-1.5 text-ember">
                    <Sparkles className="size-3.5" /> AI Thread Summary
                  </div>
                  <p className="whitespace-pre-wrap text-sm text-ink">{selected.aiSummary}</p>
                </Tile>
              )}

              <div className="space-y-2.5">
                {selected.messages.map((m) => (
                  <Tile key={m.id}>
                    <div className="flex flex-wrap justify-between gap-2 font-mono text-[11px] text-[#5B6785]">
                      <b className="text-ink">{m.from}</b>
                      <span>{m.date}</span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm text-[#3B4560]">{m.body}</p>
                  </Tile>
                ))}
              </div>

              <Tile className="space-y-3 border-volt/30">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="hud-label text-ink">Draft reply (saved to Gmail Drafts, never sent)</span>
                  <div className="flex flex-wrap gap-1">
                    {TONES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTone(t)}
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase",
                          tone === t ? "border-ink bg-ink text-white" : "border-line text-[#5B6785]",
                        )}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <Textarea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Instructions for draft (e.g. 'Say yes for Friday 4 PM and share ₹50K quote')"
                  className="bg-white text-ink"
                />
                <Button onClick={createDraft} disabled={drafting}>
                  {drafting ? <Loader2 className="animate-spin" /> : <FilePlus2 className="size-4" />} Save draft to Gmail
                </Button>

                {draftPreview && (
                  <div className="rounded-2xl border border-ok/40 bg-ok/5 p-3">
                    <div className="mb-1 flex items-center justify-between">
                      <StepChip tone="green">Saved to Gmail Drafts ✓</StepChip>
                      <a
                        href={draftPreview.gmailUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs font-bold text-volt hover:underline"
                      >
                        Open in Gmail <ExternalLink className="size-3" />
                      </a>
                    </div>
                    <pre className="mt-2 whitespace-pre-wrap font-sans text-sm text-ink">{draftPreview.preview}</pre>
                  </div>
                )}
              </Tile>
            </div>
          )}
        </ScreenCard>
      </div>
    </div>
  );
}
