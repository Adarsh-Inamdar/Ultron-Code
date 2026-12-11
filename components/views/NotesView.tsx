"use client";

import { motion } from "framer-motion";
import {
  Check,
  CheckSquare,
  Clapperboard,
  FilePlus2,
  Loader2,
  Mic,
  Pin,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GlassPanel } from "@/components/ultron/GlassPanel";
import { PageHeader } from "@/components/ultron/PageHeader";
import { ScreenCard, Tile } from "@/components/ultron/ScreenCard";
import { ModeBadge } from "@/components/ultron/StepChip";
import { toast } from "@/components/ultron/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { pop, stagger } from "@/lib/motion";
import { fmtShortDate } from "@/lib/time";
import type { IntegrationMode, NoteItem, NoteKind } from "@/lib/types";
import { cn } from "@/lib/utils";
import { createSpeechRecognition, isWebSpeechSupported, transcribeRecordedBlob, useVoiceRecorder } from "@/lib/voice";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "pinned", label: "Pinned" },
  { id: "idea", label: "Ideas" },
  { id: "meeting", label: "Meetings" },
  { id: "journal", label: "Journal" },
  { id: "script", label: "Scripts" },
  { id: "lecture", label: "Lectures" },
  { id: "trash", label: "Trash" },
] as const;

const TEMPLATES: { label: string; kind: NoteKind; body: string }[] = [
  { label: "Blank", kind: "general", body: "" },
  {
    label: "Video idea",
    kind: "idea",
    body: "## Hook\n\n## Why now\n\n## 3 key points\n1. \n2. \n3. \n\n## Visuals\n\n## CTA\n",
  },
  {
    label: "Meeting",
    kind: "meeting",
    body: "## Attendees\n\n## Agenda\n\n## Decisions\n- \n\n## Action items\n- ",
  },
  {
    label: "Daily journal",
    kind: "journal",
    body: "## Wins\n\n## Struggles\n\n## Learned\n\n## Tomorrow's top 3\n1. \n2. \n3. ",
  },
  {
    label: "Lecture",
    kind: "lecture",
    body: "## Topic\n\n## Key concepts\n- \n\n## Examples\n\n## Questions\n\n## Summary\n",
  },
  {
    label: "Book notes",
    kind: "general",
    body: "## Big idea\n\n## Favourite takeaways\n- \n\n## How I'll use it\n",
  },
];

export function NotesView({ initialNotes, mode }: { initialNotes: NoteItem[]; mode: IntegrationMode }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [notes, setNotes] = useState<NoteItem[]>(initialNotes);
  const [selectedId, setSelectedId] = useState<string | null>(initialNotes[0]?.id ?? null);
  const [filter, setFilter] = useState<string>("all");
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [searchMode, setSearchMode] = useState<"keyword" | "semantic">("keyword");
  const [askAnswer, setAskAnswer] = useState<{ answer: string; cited: { id: string; title: string }[] } | null>(null);
  const [asking, setAsking] = useState(false);
  const [loadingList, setLoadingList] = useState(false);

  // Editor state
  const active = useMemo(() => notes.find((n) => n.id === selectedId) ?? null, [notes, selectedId]);
  const [title, setTitle] = useState(active?.title ?? "");
  const [body, setBody] = useState(active?.body ?? "");
  const [kind, setKind] = useState<NoteKind>(active?.kind ?? "general");
  const [tagsText, setTagsText] = useState(active?.tags.join(", ") ?? "");
  const [preview, setPreview] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [summaryBox, setSummaryBox] = useState<string | null>(null);

  const recorder = useVoiceRecorder();
  const recRef = useRef<ReturnType<typeof createSpeechRecognition>>(null);

  const syncEditor = useCallback((n: NoteItem | null) => {
    setTitle(n?.title ?? "");
    setBody(n?.body ?? "");
    setKind(n?.kind ?? "general");
    setTagsText(n?.tags.join(", ") ?? "");
    setSaveState("idle");
    setSummaryBox(null);
  }, []);

  // Load notes on filter/query/searchMode change
  const reload = useCallback(async () => {
    setLoadingList(true);
    const params = new URLSearchParams();
    if (query.trim()) {
      params.set("q", query.trim());
      params.set("mode", searchMode);
    }
    if (filter === "pinned") params.set("pinned", "true");
    else if (filter === "trash") params.set("trash", "true");
    else if (filter !== "all") params.set("kind", filter);
    if (activeTag) params.set("tag", activeTag);

    try {
      const res = await fetch(`/api/notes?${params.toString()}`);
      if (res.ok) {
        const j = (await res.json()) as { notes: NoteItem[] };
        setNotes(j.notes);
      }
    } finally {
      setLoadingList(false);
    }
  }, [activeTag, filter, query, searchMode]);

  useEffect(() => {
    const t = window.setTimeout(() => void reload(), query ? 280 : 0);
    return () => clearTimeout(t);
  }, [reload, query]);

  // Handle Android share_target params
  useEffect(() => {
    const sTitle = searchParams.get("shareTitle");
    const sText = searchParams.get("shareText");
    const sUrl = searchParams.get("shareUrl");
    if (sTitle || sText || sUrl) {
      const combined = [sText, sUrl].filter(Boolean).join("\n\n");
      fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: sTitle || undefined, body: combined || "Shared note" }),
      })
        .then((r) => r.json())
        .then((j: { note?: NoteItem }) => {
          if (j.note) {
            setNotes((prev) => [j.note!, ...prev]);
            setSelectedId(j.note.id);
            syncEditor(j.note);
            toast("Shared content saved to Notes");
            router.replace("/notes");
          }
        })
        .catch(() => {});
    }
  }, [searchParams, router, syncEditor]);

  // 2s Autosave for active note
  useEffect(() => {
    if (!active || active.deletedAt) return;
    const tags = tagsText
      .split(",")
      .map((t) => t.trim().toLowerCase().replace(/^#/, ""))
      .filter(Boolean);
    const unchanged =
      title === active.title &&
      body === active.body &&
      kind === active.kind &&
      tags.join(",") === active.tags.join(",");
    if (unchanged) return;

    const id = window.setTimeout(async () => {
      setSaveState("saving");
      const res = await fetch("/api/notes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: active.id, title, body, kind, tags }),
      });
      if (res.ok) {
        const j = (await res.json()) as { note: NoteItem };
        setNotes((prev) => prev.map((x) => (x.id === j.note.id ? j.note : x)));
        setSaveState("saved");
      }
    }, 2000);
    return () => clearTimeout(id);
  }, [active, body, kind, tagsText, title]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of notes) {
      for (const t of n.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14);
  }, [notes]);

  const createFromTemplate = async (tpl: (typeof TEMPLATES)[number]) => {
    const res = await fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: tpl.label === "Blank" ? "Untitled note" : `${tpl.label} — ${new Date().toLocaleDateString("en-IN")}`,
        body: tpl.body || "Start writing…",
        kind: tpl.kind,
      }),
    });
    if (res.ok) {
      const j = (await res.json()) as { note: NoteItem };
      setNotes((prev) => [j.note, ...prev]);
      setSelectedId(j.note.id);
      syncEditor(j.note);
      toast(`${tpl.label} note created`);
    }
  };

  const toggleVoiceNote = async () => {
    if (recorder.recording) {
      recRef.current?.stop();
      recRef.current = null;
      const blob = await recorder.stop();
      let transcript = body;
      if (blob && blob.size > 0) {
        const stt = await transcribeRecordedBlob(blob);
        if (stt.text) transcript = stt.text;
        else if (stt.error && stt.status !== 503 && !transcript.trim()) toast(stt.error, "error");
      }
      if (transcript.trim()) {
        const res = await fetch("/api/notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: transcript.trim(), source: "voice" }),
        });
        if (res.ok) {
          const j = (await res.json()) as { note: NoteItem };
          setNotes((prev) => [j.note, ...prev]);
          setSelectedId(j.note.id);
          syncEditor(j.note);
          toast("Voice note saved · auto-titling in background");
        }
      }
      return;
    }

    try {
      let liveTranscript = "";
      if (isWebSpeechSupported()) {
        const rec = createSpeechRecognition({
          continuous: true,
          onTranscript(t, isFinal) {
            if (isFinal && t) {
              liveTranscript = liveTranscript ? `${liveTranscript} ${t}` : t;
              setBody(liveTranscript);
            }
          },
        });
        recRef.current = rec;
        rec?.start();
      }
      await recorder.start();
      toast("Recording voice note (max 5m)… click again to save", "info");
    } catch {
      toast("Allow microphone permission to record voice notes", "error");
    }
  };

  const askMyNotes = async () => {
    if (!query.trim()) return;
    setAsking(true);
    const res = await fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ask", question: query.trim() }),
    });
    if (res.ok) {
      const j = (await res.json()) as { answer: string; cited: { id: string; title: string }[] };
      setAskAnswer(j);
    }
    setAsking(false);
  };

  return (
    <div>
      <PageHeader
        label="Module · Smart Notes"
        title="Second Brain"
        mode={mode}
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant={recorder.recording ? "destructive" : "secondary"} onClick={toggleVoiceNote}>
              {recorder.recording ? <Square className="size-4" /> : <Mic className="size-4" />}
              {recorder.recording ? "Stop & Save" : "Voice note"}
            </Button>
            {TEMPLATES.slice(0, 4).map((t) => (
              <Button key={t.label} size="sm" variant="ghost" className="border border-white/15 text-white" onClick={() => createFromTemplate(t)}>
                <FilePlus2 className="size-3.5 text-ember" /> {t.label}
              </Button>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
        {/* Left: Search, Filters & Note List */}
        <GlassPanel label={`${notes.length} notes`} title="Library" className="h-fit space-y-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-mist" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchMode === "semantic" ? "Search by meaning or ask…" : "Search notes…"}
                className="h-9 pl-9 text-white"
              />
            </div>
            <div className="flex rounded-xl border border-white/15 p-0.5">
              {(["keyword", "semantic"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSearchMode(m)}
                  className={cn(
                    "rounded-lg px-2.5 font-mono text-[10px] font-bold uppercase",
                    searchMode === m ? "bg-ember text-ink" : "text-mist",
                  )}
                >
                  {m === "keyword" ? "Key" : "Smart"}
                </button>
              ))}
            </div>
          </div>

          {query.trim() && searchMode === "semantic" && (
            <Button size="sm" variant="secondary" className="w-full" onClick={askMyNotes} disabled={asking}>
              {asking ? <Loader2 className="animate-spin" /> : <Sparkles className="text-ember" />} Ask my notes: “{query.trim().slice(0, 28)}”
            </Button>
          )}

          {askAnswer && (
            <div className="rounded-2xl border border-ember/40 bg-ember/10 p-3 text-sm text-[#EAF0FF]">
              <div className="hud-label mb-1 text-ember">Answer from notes</div>
              <p className="whitespace-pre-wrap leading-relaxed">{askAnswer.answer}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={cn(
                  "rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-wider transition",
                  filter === f.id ? "border-ember bg-ember/20 text-ember-soft" : "border-white/15 text-mist hover:text-white",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>

          {allTags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {allTags.map(([t]) => (
                <button
                  key={t}
                  onClick={() => setActiveTag(activeTag === t ? null : t)}
                  className={cn(
                    "rounded-md px-2 py-0.5 font-mono text-[10px]",
                    activeTag === t ? "bg-ion text-ink" : "bg-white/5 text-mist hover:text-white",
                  )}
                >
                  #{t}
                </button>
              ))}
            </div>
          )}

          <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
            {loadingList && <div className="py-4 text-center text-xs text-mist">Searching…</div>}
            {!loadingList && notes.length === 0 && <div className="py-6 text-center text-sm text-mist">No matching notes.</div>}
            <motion.div variants={stagger(0.03)} initial="hidden" animate="show" className="space-y-2">
              {notes.map((n) => (
                <motion.button
                  key={n.id}
                  variants={pop}
                  type="button"
                  onClick={() => {
                    setSelectedId(n.id);
                    syncEditor(n);
                  }}
                  className={cn(
                    "w-full rounded-2xl border p-3 text-left transition",
                    n.id === selectedId ? "border-ember/60 bg-ember/10" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-1 font-heading text-sm font-bold text-white">{n.title}</span>
                    {n.pinned && <Pin className="size-3.5 shrink-0 text-ember" />}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-mist">{n.summary || n.body}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] uppercase text-ion">{n.kind}</span>
                    {n.tags.slice(0, 3).map((t) => (
                      <span key={t} className="font-mono text-[10px] text-mist">
                        #{t}
                      </span>
                    ))}
                    <span className="ml-auto font-mono text-[10px] text-mist/70">{fmtShortDate(n.updatedAt)}</span>
                  </div>
                  {typeof n.similarity === "number" && (
                    <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/10">
                      <div className="h-full bg-signature" style={{ width: `${Math.round(Math.max(0.1, Math.min(1, n.similarity)) * 100)}%` }} />
                    </div>
                  )}
                </motion.button>
              ))}
            </motion.div>
          </div>
        </GlassPanel>

        {/* Right: Light Screen Card Markdown Editor */}
        <ScreenCard url={`notes.ultron/${active?.kind ?? "new"}`} badge={<ModeBadge mode={mode} />}>
          {!active ? (
            <div className="py-16 text-center text-sm text-[#5B6785]">Select a note or pick a template above to start writing.</div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="min-w-[200px] flex-1 bg-white font-heading text-lg font-bold text-ink"
                  placeholder="Note title"
                />
                <select
                  value={kind}
                  onChange={(e) => setKind(e.target.value as NoteKind)}
                  aria-label="Note type"
                  className="h-10 rounded-xl border border-line bg-white px-3 font-mono text-xs text-ink"
                >
                  {["general", "idea", "meeting", "journal", "script", "lecture", "research"].map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                <Button
                  size="sm"
                  variant={active.pinned ? "default" : "secondary"}
                  className="border-line"
                  onClick={async () => {
                    const res = await fetch("/api/notes", {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ id: active.id, pinned: !active.pinned }),
                    });
                    if (res.ok) {
                      const j = (await res.json()) as { note: NoteItem };
                      setNotes((prev) => prev.map((x) => (x.id === j.note.id ? j.note : x)));
                    }
                  }}
                >
                  <Pin className="size-3.5" /> {active.pinned ? "Pinned" : "Pin"}
                </Button>
                <span className="font-mono text-[11px] text-[#5B6785]">
                  {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved ✓" : ""}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="tags, comma separated"
                  className="h-9 flex-1 bg-white font-mono text-xs text-ink"
                />
                <div className="flex rounded-xl border border-line bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreview(false)}
                    className={cn("rounded-lg px-3 py-1 font-mono text-[11px]", !preview ? "bg-ink text-white" : "text-[#5B6785]")}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreview(true)}
                    className={cn("rounded-lg px-3 py-1 font-mono text-[11px]", preview ? "bg-ink text-white" : "text-[#5B6785]")}
                  >
                    Preview
                  </button>
                </div>
              </div>

              {preview ? (
                <Tile className="min-h-[300px] whitespace-pre-wrap text-sm leading-relaxed text-ink">{body}</Tile>
              ) : (
                <Textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="min-h-[300px] bg-white font-mono text-sm leading-relaxed text-ink"
                  placeholder="Write in Markdown…"
                />
              )}

              {summaryBox && (
                <Tile className="border-ember/40 bg-[#FFF6EE]">
                  <div className="hud-label mb-1 text-ember">AI Summary</div>
                  <p className="whitespace-pre-wrap text-sm text-ink">{summaryBox}</p>
                </Tile>
              )}

              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                {active.deletedAt ? (
                  <Button
                    size="sm"
                    onClick={async () => {
                      const res = await fetch("/api/notes", {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ id: active.id, restore: true }),
                      });
                      if (res.ok) {
                        toast("Note restored");
                        void reload();
                      }
                    }}
                  >
                    <RotateCcw className="size-3.5" /> Restore
                  </Button>
                ) : (
                  <>
                    <Button
                      size="sm"
                      onClick={async () => {
                        const res = await fetch("/api/notes", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "make_tasks", id: active.id }),
                        });
                        if (res.ok) {
                          const j = (await res.json()) as { created: unknown[] };
                          toast(`Created ${j.created.length} task(s) in Tasks tab`);
                        }
                      }}
                    >
                      <CheckSquare className="size-3.5" /> Make tasks
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="border-line"
                      onClick={() => router.push(`/youtube?tab=script&idea=${encodeURIComponent(title || body.slice(0, 80))}`)}
                    >
                      <Clapperboard className="size-3.5" /> Make script
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="border-line"
                      onClick={async () => {
                        const res = await fetch("/api/notes", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ action: "summarise", id: active.id }),
                        });
                        if (res.ok) {
                          const j = (await res.json()) as { summary: string };
                          setSummaryBox(j.summary);
                        }
                      }}
                    >
                      <Check className="size-3.5" /> Summarise
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      className="ml-auto"
                      onClick={async () => {
                        const res = await fetch(`/api/notes?id=${encodeURIComponent(active.id)}`, { method: "DELETE" });
                        if (res.ok) {
                          toast("Delete approval card created (check the bell)");
                        }
                      }}
                    >
                      <Trash2 className="size-3.5" /> Delete
                    </Button>
                  </>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.label}
                    type="button"
                    onClick={() => createFromTemplate(t)}
                    className="rounded-lg border border-line bg-white px-2.5 py-1 font-mono text-[11px] text-[#5B6785] hover:text-ink"
                  >
                    + {t.label} template
                  </button>
                ))}
              </div>
            </div>
          )}
        </ScreenCard>
      </div>
    </div>
  );
}
