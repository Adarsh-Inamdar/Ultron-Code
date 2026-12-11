"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Brain, Check, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import { useState } from "react";
import { GlassPanel } from "@/components/ultron/GlassPanel";
import { PageHeader } from "@/components/ultron/PageHeader";
import { toast } from "@/components/ultron/Toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { pop, stagger } from "@/lib/motion";
import { actions, useUltron } from "@/lib/store";
import type { IntegrationMode, MemoryItem } from "@/lib/types";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [
  { key: "Brand rate", value: "₹80K for a 60-second integration", from: "Chat · NovaTech discussion" },
  { key: "Editor", value: "Prefers final script by Thursday night", from: "Meeting · Editor sync" },
];

export function MemoryView({ initialMemories, mode }: { initialMemories: MemoryItem[]; mode: IntegrationMode }) {
  const [memories, setMemories] = useState<MemoryItem[]>(initialMemories);
  const enabled = useUltron((s) => s.settings.longTermMemory);
  const [k, setK] = useState("");
  const [v, setV] = useState("");
  const [suggestions, setSuggestions] = useState(SUGGESTIONS);

  const addChip = async (key: string, value: string) => {
    const res = await fetch("/api/memory", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, value }),
    });
    if (res.ok) {
      const j = (await res.json()) as { memory: MemoryItem };
      setMemories((prev) => [...prev, j.memory]);
      actions.addMemory(key, value);
      toast("Memory saved");
    }
  };

  const updateChip = async (id: string, key: string, value: string) => {
    const res = await fetch("/api/memory", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, key, value }),
    });
    if (res.ok) {
      const j = (await res.json()) as { memory: MemoryItem };
      setMemories((prev) => prev.map((m) => (m.id === id ? j.memory : m)));
      actions.updateMemory(id, key, value);
    }
  };

  const deleteChip = async (id: string) => {
    await fetch(`/api/memory?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setMemories((prev) => prev.filter((m) => m.id !== id));
    actions.deleteMemory(id);
    toast("Memory deleted", "info");
  };

  return (
    <div>
      <PageHeader
        label="Module · Memory"
        title="Long-term Memory"
        mode={mode}
        action={
          <label className="glass flex items-center gap-3 rounded-full! px-4 py-2">
            <Brain className={cn("size-4", enabled ? "text-ember" : "text-mist")} />
            <span className="font-heading text-sm font-bold text-white">Long-term memory</span>
            <Switch checked={enabled} onCheckedChange={(c) => actions.setSetting("longTermMemory", c)} className="data-checked:bg-ember!" aria-label="Long-term memory" />
          </label>
        }
      />

      <div className={cn("grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_340px]", !enabled && "opacity-60")}>
        <GlassPanel label={`${memories.length} memories`} title="What Ultron knows about you">
          <motion.div variants={stagger(0.03)} initial="hidden" animate="show" className="flex flex-wrap gap-2.5">
            <AnimatePresence>
              {memories.map((m) => (
                <Chip key={m.id} m={m} onUpdate={updateChip} onDelete={deleteChip} />
              ))}
            </AnimatePresence>
          </motion.div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!k.trim() || !v.trim()) return;
              await addChip(k.trim(), v.trim());
              setK("");
              setV("");
            }}
            className="mt-5 flex flex-col gap-2 border-t border-white/10 pt-5 sm:flex-row"
          >
            <Input value={k} onChange={(e) => setK(e.target.value)} placeholder="Label (e.g. Upload days)" className="h-10 text-white sm:w-48" />
            <Input value={v} onChange={(e) => setV(e.target.value)} placeholder="What should Ultron remember?" className="h-10 flex-1 text-white" />
            <Button type="submit" className="h-10">
              <Plus /> Add
            </Button>
          </form>
          <p className="mt-3 text-xs text-mist">
            Memories are added to Ultron&apos;s system prompt. When you have more than 30 chips, top-10 semantic similarity selects only the most relevant ones.
          </p>
        </GlassPanel>

        <GlassPanel label="Auto-suggested" title="Save this?" className="h-fit">
          <div className="space-y-3">
            {suggestions.length === 0 && <p className="text-sm text-mist">No new suggestions. Ultron suggests memories after chats.</p>}
            <AnimatePresence>
              {suggestions.map((s) => (
                <motion.div key={s.key} variants={pop} initial="hidden" animate="show" exit={{ opacity: 0, scale: 0.9 }} className="rounded-2xl border border-dashed border-ember/50 bg-ember/5 p-3">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="size-3.5 text-ember" />
                    <span className="hud-label text-ember">{s.from}</span>
                  </div>
                  <div className="mt-1.5 text-sm text-white">
                    <b className="font-heading">{s.key}:</b> {s.value}
                  </div>
                  <div className="mt-2.5 flex gap-2">
                    <Button
                      size="sm"
                      onClick={async () => {
                        await addChip(s.key, s.value);
                        setSuggestions((l) => l.filter((x) => x.key !== s.key));
                      }}
                    >
                      <Check /> Save
                    </Button>
                    <Button size="sm" variant="ghost" className="text-mist" onClick={() => setSuggestions((l) => l.filter((x) => x.key !== s.key))}>
                      Dismiss
                    </Button>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </GlassPanel>
      </div>
    </div>
  );
}

function Chip({
  m,
  onUpdate,
  onDelete,
}: {
  m: MemoryItem;
  onUpdate: (id: string, key: string, value: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [k, setK] = useState(m.key);
  const [v, setV] = useState(m.value);

  if (editing)
    return (
      <motion.form
        layout
        variants={pop}
        onSubmit={async (e) => {
          e.preventDefault();
          await onUpdate(m.id, k.trim() || m.key, v.trim() || m.value);
          setEditing(false);
        }}
        className="flex w-full flex-col gap-2 rounded-2xl border border-ember/50 bg-white/5 p-2 sm:flex-row"
      >
        <Input value={k} onChange={(e) => setK(e.target.value)} className="h-9 text-white sm:w-40" aria-label="Label" />
        <Input value={v} onChange={(e) => setV(e.target.value)} className="h-9 flex-1 text-white" aria-label="Value" autoFocus />
        <div className="flex gap-1">
          <Button type="submit" size="icon" aria-label="Save">
            <Check />
          </Button>
          <Button type="button" size="icon" variant="ghost" aria-label="Cancel" onClick={() => setEditing(false)}>
            <X />
          </Button>
        </div>
      </motion.form>
    );

  return (
    <motion.div layout variants={pop} exit={{ opacity: 0, scale: 0.8 }} className="group flex max-w-full items-center gap-2 rounded-full border border-white/15 bg-white/5 py-1.5 pl-1.5 pr-2 transition hover:border-ember/50">
      <span className="rounded-full bg-ember px-2.5 py-1 font-mono text-[10px] font-bold uppercase tracking-[1.5px] text-ink">{m.key}</span>
      <span className="truncate font-heading text-sm text-white">{m.value}</span>
      <span className="flex gap-0.5 opacity-60 transition group-hover:opacity-100">
        <button onClick={() => setEditing(true)} aria-label={`Edit ${m.key}`} className="grid size-6 place-items-center rounded-full text-mist hover:bg-white/10 hover:text-white">
          <Pencil className="size-3" />
        </button>
        <button
          onClick={() => void onDelete(m.id)}
          aria-label={`Delete ${m.key}`}
          className="grid size-6 place-items-center rounded-full text-mist hover:bg-danger/20 hover:text-danger"
        >
          <Trash2 className="size-3" />
        </button>
      </span>
    </motion.div>
  );
}
