"use client";

import { motion } from "framer-motion";
import { slideUp } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface GlassPanelProps {
  title?: React.ReactNode;
  label?: string;
  action?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
  id?: string;
}

export function GlassPanel({ title, label, action, className, children, id }: GlassPanelProps) {
  return (
    <motion.div id={id} variants={slideUp} initial="hidden" animate="show" className={cn("glass p-5", className)}>
      {(title || label || action) && (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            {label && <div className="hud-label text-mist">{label}</div>}
            {title && <h3 className="font-heading text-lg font-bold text-white">{title}</h3>}
          </div>
          {action}
        </div>
      )}
      {children}
    </motion.div>
  );
}
