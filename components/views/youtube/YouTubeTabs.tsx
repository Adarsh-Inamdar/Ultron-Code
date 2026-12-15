"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, Copy, Lightbulb, Loader2, MessageSquare, Pencil, Settings, ThumbsUp, Upload, Wand2, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Tile } from "@/components/ultron/ScreenCard";
import { StepChip } from "@/components/ultron/StepChip";
import { toast } from "@/components/ultron/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { mockScript, mockVideoIdeas } from "@/lib/integrations/mocks/youtube";
import { pop, stagger } from "@/lib/motion";
import { useUltron } from "@/lib/store";
import { fmtCompact, fmtDuration, fmtRelative, fmtTime } from "@/lib/time";
import type { CommentItem, YouTubeOverview } from "@/lib/types";
import { cn } from "@/lib/utils";

const TABS = ["videos", "ideas", "script", "comments", "schedule"] as const;
const TAB_LABEL: Record<(typeof TABS)[number], string> = {
  videos: "Videos",
  ideas: "Ideas",
  script: "Script Lab",
  comments: "Comments",
  schedule: "Schedule",
};

export function YouTubeTabs({ data }: { data: YouTubeOverview }) {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab");
  const initialIdeaParam = searchParams.get("idea") || "";

  const [tab, setTab] = useState<string>(initialTab && TABS.includes(initialTab as (typeof TABS)[number]) ? initialTab : "videos");
  const [scriptIdea, setScriptIdea] = useState(initialIdeaParam);

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(String(v))} className="gap-4">
      <div className="-mx-4 overflow-x-auto px-4 scrollbar-none sm:mx-0 sm:px-0">
        <TabsList className="h-10! rounded-full border border-line bg-white p-1">
          {TABS.map((t) => (
            <TabsTrigger key={t} value={t} className="rounded-full px-4 font-heading text-[13px] data-active:bg-ink! data-active:text-white!">
              {TAB_LABEL[t]}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>

      <TabsContent value="videos">
        <Videos data={data} />
      </TabsContent>
      <TabsContent value="ideas">
        <Ideas
          onScript={(idea) => {
            setScriptIdea(idea);
            setTab("script");
          }}
        />
      </TabsContent>
      <TabsContent value="script">
        <ScriptLab key={scriptIdea} initialIdea={scriptIdea} />
      </TabsContent>
      <TabsContent value="comments">
        <Comments comments={data.comments} />
      </TabsContent>
      <TabsContent value="schedule">
        <Schedule />
      </TabsContent>
    </Tabs>
  );
}

/* ───────────── Videos ───────────── */
function Videos({ data }: { data: YouTubeOverview }) {
  return (
    <motion.div variants={stagger(0.04)} initial="hidden" animate="show" className="grid gap-3 sm:grid-cols-2">
      {data.videos.map((v) => (
        <motion.div key={v.id} variants={pop}>
          <Tile className="flex gap-3 p-3">
            <div
              className="relative grid aspect-video w-32 shrink-0 place-items-center overflow-hidden rounded-xl sm:w-40"
              style={{ background: `linear-gradient(135deg, hsl(${v.thumbHue} 70% 22%), hsl(${(v.thumbHue + 60) % 360} 80% 45%))` }}
            >
              <span className="px-2 text-center font-display text-[10px] uppercase leading-tight text-white/90">{v.title.split(/[:—]/)[0]}</span>
              <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 font-mono text-[10px] text-white">{fmtDuration(v.durationSec)}</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="line-clamp-2 font-heading text-sm font-bold text-ink">{v.title}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-[#5B6785]">
                {v.status === "scheduled" ? (
                  <StepChip tone="orange">Scheduled · {fmtTime(v.publishedAt)}</StepChip>
                ) : (
                  <>
                    <span>{fmtCompact(v.views)} views</span>
                    <span className="flex items-center gap-1">
                      <ThumbsUp className="size-3" />
                      {fmtCompact(v.likes)}
                    </span>
                    <span className="flex items-center gap-1">
                      <MessageSquare className="size-3" />
                      {fmtCompact(v.comments)}
                    </span>
                    <span>{fmtRelative(v.publishedAt)}</span>
                  </>
                )}
              </div>
            </div>
          </Tile>
        </motion.div>
      ))}
    </motion.div>
  );
}

/* ───────────── Ideas ───────────── */
function Ideas({ onScript }: { onScript: (idea: string) => void }) {
  const [topic, setTopic] = useState("");
  const [loading, setLoading] = useState(false);
  const [ideas, setIdeas] = useState<ReturnType<typeof mockVideoIdeas>>([]);

  const generate = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/youtube/ideas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic: topic.trim() || undefined }),
      });
      const j = (await res.json()) as { ok?: boolean; result?: ReturnType<typeof mockVideoIdeas>; error?: string };
      if (j.ok && Array.isArray(j.result)) {
        setIdeas(j.result);
      } else {
        if (j.error) toast(j.error, "error");
        setIdeas(mockVideoIdeas(topic));
      }
    } catch {
      setIdeas(mockVideoIdeas(topic));
    }
    setLoading(false);
  };

  return (
    <div className="space-y-3">
      <Tile className="flex flex-col gap-2 sm:flex-row">
        <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Trend or topic (optional) — e.g. James Webb new images" className="h-10 bg-paper" />
        <Button onClick={generate} disabled={loading} className="h-10">
          {loading ? <Loader2 className="animate-spin" /> : <Lightbulb />} Generate ideas
        </Button>
      </Tile>
      <p className="px-1 text-xs text-[#5B6785]">Powered by your channel performance + the trend you type.</p>
      <motion.div variants={stagger(0.06)} initial="hidden" animate="show" className="grid gap-3 md:grid-cols-2">
        {ideas.map((i) => (
          <motion.div key={i.title} variants={pop}>
            <Tile className="h-full">
              <div className="font-heading text-base font-bold text-ink">{i.title}</div>
              <div className="mt-1 text-sm text-[#3B4560]">{i.angle}</div>
              <div className="mt-2 rounded-xl bg-paper px-3 py-2 text-xs text-[#5B6785]">
                <b className="text-ember">Why:</b> {i.why}
              </div>
              <Button size="sm" variant="secondary" className="mt-3 border-line" onClick={() => onScript(i.title)}>
                <Wand2 /> Write script
              </Button>
            </Tile>
          </motion.div>
        ))}
      </motion.div>
    </div>
  );
}

/* ───────────── Script Lab ───────────── */
function ScriptLab({ initialIdea }: { initialIdea: string }) {
  const [idea, setIdea] = useState(initialIdea);
  const [length, setLength] = useState<"short" | "long">("long");
  const [loading, setLoading] = useState(false);
  const [out, setOut] = useState<ReturnType<typeof mockScript> | null>(null);

  const generate = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/youtube/script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea: idea.trim() || "The Wow! Signal", length }),
      });
      const j = (await res.json()) as { ok?: boolean; result?: ReturnType<typeof mockScript>; error?: string };
      if (j.ok && j.result) setOut(j.result);
      else setOut(mockScript(idea, length));
    } catch {
      setOut(mockScript(idea, length));
    }
    setLoading(false);
  };

  const copy = (t: string) => {
    navigator.clipboard?.writeText(t).then(() => toast("Copied"));
  };

  return (
    <div className="space-y-3">
      <Tile className="flex flex-col gap-2 md:flex-row">
        <Input value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="Video idea — e.g. The Wow! Signal" className="h-10 bg-paper" />
        <div role="radiogroup" aria-label="Length" className="flex shrink-0 rounded-xl border border-line bg-paper p-1">
          {(["short", "long"] as const).map((l) => (
            <button key={l} role="radio" aria-checked={length === l} onClick={() => setLength(l)} className={cn("rounded-lg px-3 font-mono text-[11px] font-bold uppercase tracking-wider", length === l ? "bg-ink text-white" : "text-[#5B6785]")}>
              {l === "short" ? "Short <60s" : "Long 8–10m"}
            </button>
          ))}
        </div>
        <Button onClick={generate} disabled={loading} className="h-10">
          {loading ? <Loader2 className="animate-spin" /> : <Wand2 />} Generate
        </Button>
      </Tile>

      <AnimatePresence>
        {out && (
          <motion.div variants={stagger(0.06)} initial="hidden" animate="show" className="grid gap-3 lg:grid-cols-2">
            <Section title="Hook" onCopy={() => copy(out.hook)}>
              <p className="font-heading text-[15px] font-bold leading-snug text-ink">{out.hook}</p>
            </Section>
            <Section title="Title options" onCopy={() => copy(out.titles.join("\n"))}>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-ink">
                {out.titles.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
            </Section>
            <Section title="Script outline" onCopy={() => copy(out.script.join("\n"))} className="lg:col-span-2">
              <ul className="space-y-1.5 text-sm text-[#3B4560]">
                {out.script.map((s) => (
                  <li key={s} className="rounded-lg bg-paper px-3 py-2 font-mono text-xs">
                    {s}
                  </li>
                ))}
              </ul>
            </Section>
            <Section title="Description" onCopy={() => copy(out.description)}>
              <pre className="whitespace-pre-wrap font-sans text-sm text-[#3B4560]">{out.description}</pre>
            </Section>
            <div className="space-y-3">
              <Section title="Tags" onCopy={() => copy(out.tags.join(", "))}>
                <div className="flex flex-wrap gap-1.5">
                  {out.tags.map((t) => (
                    <span key={t} className="rounded-full bg-paper px-2.5 py-1 font-mono text-[11px] text-ink">
                      #{t}
                    </span>
                  ))}
                </div>
              </Section>
              <Section title="Thumbnail text" onCopy={() => copy(out.thumbnailText.join(" / "))}>
                <div className="flex flex-wrap gap-2">
                  {out.thumbnailText.map((t) => (
                    <span key={t} className="rounded-lg bg-ink px-3 py-1.5 font-display text-sm uppercase text-ember-soft">
                      {t}
                    </span>
                  ))}
                </div>
              </Section>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Section({ title, onCopy, className, children }: { title: string; onCopy: () => void; className?: string; children: React.ReactNode }) {
  return (
    <motion.div variants={pop} className={className}>
      <Tile className="h-full">
        <div className="mb-2 flex items-center justify-between">
          <span className="hud-label text-[#5B6785]">{title}</span>
          <button onClick={onCopy} aria-label={`Copy ${title}`} className="text-[#5B6785] hover:text-ink">
            <Copy className="size-3.5" />
          </button>
        </div>
        {children}
      </Tile>
    </motion.div>
  );
}

/* ───────────── Comments ───────────── */
function Comments({ comments }: { comments: CommentItem[] }) {
  return (
    <motion.div variants={stagger(0.05)} initial="hidden" animate="show" className="space-y-3">
      <p className="px-1 text-xs text-[#5B6785]">AI drafts every reply. Nothing is posted until you press Approve.</p>
      {comments.map((c) => (
        <CommentRow key={c.id} c={c} />
      ))}
    </motion.div>
  );
}

function CommentRow({ c }: { c: CommentItem }) {
  const [draft, setDraft] = useState(c.draftReply);
  const [editing, setEditing] = useState(false);
  const [status, setStatus] = useState<"draft" | "posted" | "dismissed">("draft");
  const [busy, setBusy] = useState(false);
  const paused = useUltron((s) => s.settings.paused);

  const approve = async () => {
    if (paused) return toast("Ultron is paused — tools are off", "error");
    setBusy(true);
    const res = await fetch("/api/youtube/comments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commentId: c.id, text: draft, approveNow: true }),
    });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: { demo?: boolean }; error?: string };
    if (res.ok && j.ok) {
      setStatus("posted");
      setEditing(false);
      toast(j.result?.demo ? "Reply approved (demo mode)" : "Reply posted to YouTube ✓");
    } else {
      toast(j.error || "Failed to post reply", "error");
    }
    setBusy(false);
  };

  return (
    <motion.div variants={pop}>
      <Tile className={cn(status === "dismissed" && "opacity-50")}>
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#5B6785]">
          <b className="font-heading text-sm text-ink">{c.author}</b>
          <span>· {fmtRelative(c.publishedAt)}</span>
          <span className="flex items-center gap-1">
            · <ThumbsUp className="size-3" /> {c.likes}
          </span>
          <span className="truncate">· on “{c.videoTitle}”</span>
        </div>
        <p className="mt-1.5 text-sm text-ink">{c.text}</p>

        <div className="mt-3 rounded-2xl border border-dashed border-ember/50 bg-[#FFF6EE] p-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="hud-label text-ember">AI reply draft</span>
            {status === "posted" && <StepChip tone="green">Approved</StepChip>}
            {status === "dismissed" && <StepChip tone="muted">Dismissed</StepChip>}
          </div>
          {editing ? (
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} className="bg-white" />
          ) : (
            <p className="text-sm text-ink">{draft}</p>
          )}
          {status === "draft" && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button size="sm" onClick={approve} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Check />} Approve
              </Button>
              <Button size="sm" variant="secondary" className="border-line" onClick={() => setEditing((e) => !e)}>
                <Pencil /> {editing ? "Done" : "Edit"}
              </Button>
              <Button size="sm" variant="destructive" onClick={() => setStatus("dismissed")}>
                <X /> Cancel
              </Button>
            </div>
          )}
        </div>
      </Tile>
    </motion.div>
  );
}

/* ───────────── Schedule ───────────── */
function Schedule() {
  const allowUploads = useUltron((s) => s.settings.allowUploads);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [publishAt, setPublishAt] = useState("");
  const [privacy, setPrivacy] = useState<"public" | "unlisted" | "private">("public");
  const [confirmUpload, setConfirmUpload] = useState(false);
  const [uploading, setUploading] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !publishAt) return toast("Add a title and publish time", "error");
    setConfirmUpload(true);
  };

  const executeUpload = async () => {
    setUploading(true);
    const when = new Date(`${publishAt}:00+05:30`);
    const form = new FormData();
    form.append("title", title);
    form.append("description", description);
    form.append("tags", tags);
    form.append("publishAt", when.toISOString());
    form.append("privacy", privacy);
    if (file) form.append("file", file);

    const res = await fetch("/api/youtube/upload", { method: "POST", body: form });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
    if (res.ok && j.ok) {
      toast(j.message || "Scheduled upload");
      setConfirmUpload(false);
      setTitle("");
      setDescription("");
      setTags("");
      setFile(null);
    } else {
      toast(j.message || "Upload failed", "error");
    }
    setUploading(false);
  };

  if (!allowUploads)
    return (
      <Tile className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
        <div className="grid size-11 place-items-center rounded-2xl bg-paper text-ember">
          <Upload className="size-5" />
        </div>
        <div className="flex-1">
          <div className="font-heading font-bold text-ink">Uploads are off</div>
          <p className="text-sm text-[#5B6785]">Turn on “Allow uploads” in Settings. Ultron will then ask Google for the YouTube upload permission.</p>
        </div>
        <Button render={<Link href="/settings" />} nativeButton={false} variant="secondary" className="border-line">
          <Settings /> Open Settings
        </Button>
      </Tile>
    );

  return (
    <Tile>
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line bg-paper p-6 text-center md:row-span-3">
          <Upload className="size-6 text-ember" />
          <span className="font-heading text-sm font-bold text-ink">{file ? file.name : "Choose video file"}</span>
          <span className="text-xs text-[#5B6785]">{file ? `${(file.size / 1e6).toFixed(1)} MB` : "MP4 / MOV · uploaded only after you approve"}</span>
          <input type="file" accept="video/*" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className="h-10 bg-paper" />
        <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description" className="min-h-20 bg-paper" />
        <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="Tags, comma separated" className="h-10 bg-paper" />
        <label className="flex flex-col gap-1">
          <span className="hud-label text-[#5B6785]">Publish time (IST)</span>
          <Input type="datetime-local" value={publishAt} onChange={(e) => setPublishAt(e.target.value)} className="h-10 bg-paper" />
        </label>
        <div className="flex flex-col gap-1">
          <span className="hud-label text-[#5B6785]">Visibility</span>
          <div className="flex rounded-xl border border-line bg-paper p-1">
            {(["public", "unlisted", "private"] as const).map((p) => (
              <button type="button" key={p} onClick={() => setPrivacy(p)} className={cn("flex-1 rounded-lg py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider", privacy === p ? "bg-ink text-white" : "text-[#5B6785]")}>
                {p}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 md:col-span-2">
          {!confirmUpload ? (
            <Button type="submit" size="lg">
              <Upload /> Schedule (needs approval)
            </Button>
          ) : (
            <div className="flex w-full flex-wrap items-center gap-2 rounded-2xl border border-ember/50 bg-[#FFF6EE] p-3">
              <span className="flex-1 text-sm text-ink">
                Confirm upload: <b>{title}</b> ({privacy} · {publishAt})?
              </span>
              <Button type="button" size="sm" onClick={executeUpload} disabled={uploading}>
                {uploading ? <Loader2 className="animate-spin" /> : <Check />} Approve & upload
              </Button>
              <Button type="button" size="sm" variant="destructive" onClick={() => setConfirmUpload(false)}>
                <X /> Cancel
              </Button>
            </div>
          )}
        </div>
      </form>
    </Tile>
  );
}
