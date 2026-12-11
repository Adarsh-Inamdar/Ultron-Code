"use client";

import { motion } from "framer-motion";
import { pop } from "@/lib/motion";
import { ModeBadge } from "./StepChip";

export function PageHeader({ label, title, mode, action }: { label: string; title: string; mode?: "live" | "demo" | "error"; action?: React.ReactNode }) {
  return (
    <motion.div variants={pop} initial="hidden" animate="show" className="mb-5 mt-2 flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="hud-label mb-1 flex items-center gap-2 text-mist">
          {label}
          {mode && <ModeBadge mode={mode} />}
        </div>
        <h1 className="font-display text-2xl uppercase tracking-[-0.02em] text-white sm:text-4xl">{title}</h1>
      </div>
      {action}
    </motion.div>
  );
}
