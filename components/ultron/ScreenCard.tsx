"use client";

import { motion } from "framer-motion";
import { Lock } from "lucide-react";
import { slideUp } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface ScreenCardProps {
  url: string;
  badge?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

/** Light "browser window" card. Module content lives inside these. */
export function ScreenCard({ url, badge, className, bodyClassName, children }: ScreenCardProps) {
  return (
    <motion.section variants={slideUp} initial="hidden" animate="show" className={cn("screen-card light-scope overflow-hidden", className)}>
      <div className="flex items-center gap-3 border-b border-line bg-white/70 px-4 py-3 sm:px-5">
        <div className="flex gap-1.5">
          <span className="size-3 rounded-full bg-[#FF5F57]" />
          <span className="size-3 rounded-full bg-[#FEBC2E]" />
          <span className="size-3 rounded-full bg-[#28C840]" />
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full border border-line bg-paper px-3 py-1.5 font-mono text-[11px] text-[#5B6785]">
          <Lock className="size-3 shrink-0" />
          <span className="truncate">{url}</span>
        </div>
        {badge}
      </div>
      <div className={cn("p-4 sm:p-6", bodyClassName)}>{children}</div>
    </motion.section>
  );
}

/** Small white tile used inside screen cards. */
export function Tile({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("rounded-2xl border border-line bg-white p-4 shadow-[0_1px_0_rgba(14,20,36,0.04)]", className)}>{children}</div>;
}
