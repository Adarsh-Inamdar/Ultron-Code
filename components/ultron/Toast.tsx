"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, AlertTriangle, Info } from "lucide-react";
import { useSyncExternalStore } from "react";
import { popSpring } from "@/lib/motion";

type Tone = "success" | "error" | "info";
interface ToastItem {
  id: number;
  message: string;
  tone: Tone;
}

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const EMPTY: ToastItem[] = [];

export function toast(message: string, tone: Tone = "success", ms = 3200) {
  const id = ++seq;
  items = [...items, { id, message, tone }].slice(-4);
  emit();
  window.setTimeout(() => {
    items = items.filter((t) => t.id !== id);
    emit();
  }, ms);
}

const icon = {
  success: <Check className="size-3.5 text-ink" strokeWidth={3} />,
  error: <AlertTriangle className="size-3.5 text-white" strokeWidth={2.5} />,
  info: <Info className="size-3.5 text-ink" strokeWidth={2.5} />,
};
const dot = { success: "bg-ok", error: "bg-danger", info: "bg-ion" };

export function Toaster() {
  const list = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => items,
    () => EMPTY,
  );
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[100] flex flex-col items-center gap-2 px-4 md:bottom-8">
      <AnimatePresence>
        {list.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 20, scale: 0.88 }}
            animate={{ opacity: 1, y: 0, scale: 1, transition: popSpring }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            role="status"
            className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-white/10 bg-ink py-2 pl-2 pr-4 text-sm font-medium text-white shadow-[0_10px_40px_rgba(0,0,0,.5)]"
          >
            <span className={`grid size-6 place-items-center rounded-full ${dot[t.tone]}`}>{icon[t.tone]}</span>
            {t.message}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
