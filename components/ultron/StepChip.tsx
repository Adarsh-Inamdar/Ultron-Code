import { cn } from "@/lib/utils";

type Tone = "orange" | "cyan" | "green" | "red" | "dark" | "muted";

const tones: Record<Tone, string> = {
  orange: "bg-ember text-ink",
  cyan: "bg-ion text-ink",
  green: "bg-ok text-ink",
  red: "bg-danger text-white",
  dark: "bg-ink text-white",
  muted: "bg-white/10 text-mist",
};

/** Mono pill: STEP 01, LIVE, DEMO … */
export function StepChip({ children, tone = "orange", className }: { children: React.ReactNode; tone?: Tone; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-bold uppercase leading-none tracking-[2px]",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Small badge every module shows while running on mock data. */
export function ModeBadge({ mode }: { mode: "live" | "demo" | "error" }) {
  if (mode === "live")
    return (
      <StepChip tone="green">
        <span className="size-1.5 rounded-full bg-ink" /> LIVE
      </StepChip>
    );
  if (mode === "error") return <StepChip tone="red">ERROR</StepChip>;
  return <StepChip tone="orange">DEMO</StepChip>;
}
