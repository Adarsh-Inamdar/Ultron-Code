import { cn } from "@/lib/utils";

interface HudBarProps {
  value: number; // 0..1
  segments?: number;
  label?: string;
  className?: string;
  light?: boolean;
}

/** Segmented thin progress bar with a signature-gradient fill. */
export function HudBar({ value, segments = 24, label, className, light }: HudBarProps) {
  const filled = Math.round(Math.max(0, Math.min(1, value)) * segments);
  return (
    <div className={cn("w-full", className)}>
      <div className="flex gap-[3px]">
        {Array.from({ length: segments }, (_, i) => (
          <span
            key={i}
            className="h-1.5 flex-1 rounded-[2px]"
            style={
              i < filled
                ? {
                    background: "var(--signature)",
                    backgroundSize: `${segments * 100}% 100%`,
                    backgroundPosition: `${(i / Math.max(1, segments - 1)) * 100}% 0`,
                  }
                : { background: light ? "#E3E6EF" : "rgba(255,255,255,.1)" }
            }
          />
        ))}
      </div>
      {label && <div className={cn("hud-label mt-1.5", light ? "text-[#5B6785]" : "text-mist")}>{label}</div>}
    </div>
  );
}
