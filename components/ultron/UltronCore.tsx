"use client";

import { useEffect, useId, useRef } from "react";
import { cn } from "@/lib/utils";

export type CoreState = "idle" | "listening" | "thinking" | "speaking";

interface UltronCoreProps {
  state?: CoreState;
  size?: number | string;
  /** Returns the live audio level 0..1 (mic while listening, TTS while speaking). */
  getLevel?: () => number;
  className?: string;
}

// Ring speeds in degrees/second for each state. Thinking spins ring 3 backwards.
const SPEEDS: Record<CoreState, [number, number, number, number]> = {
  idle: [8, -14, 4, 30],
  listening: [22, -44, 10, 80],
  thinking: [48, -72, -26, 130],
  speaking: [14, -26, 6, 54],
};

const C = 200; // viewBox center

const round3 = (n: number) => Math.round(n * 1000) / 1000;

const TICKS = Array.from({ length: 72 }, (_, i) => {
  const long = i % 6 === 0;
  const a = (i / 72) * Math.PI * 2;
  const r1 = long ? 112 : 117;
  const r2 = 124;
  return {
    x1: round3(C + Math.cos(a) * r1),
    y1: round3(C + Math.sin(a) * r1),
    x2: round3(C + Math.cos(a) * r2),
    y2: round3(C + Math.sin(a) * r2),
    long,
  };
});

export function UltronCore({ state = "idle", size = 360, getLevel, className }: UltronCoreProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const id = (n: string) => `${n}-${uid}`;

  const ring1 = useRef<SVGGElement>(null);
  const ring2 = useRef<SVGGElement>(null);
  const ring3 = useRef<SVGGElement>(null);
  const ring4 = useRef<SVGGElement>(null);
  const core = useRef<SVGGElement>(null);
  const cyanGlow = useRef<SVGCircleElement>(null);
  const shimmer = useRef<SVGCircleElement>(null);
  const waves = useRef<(SVGCircleElement | null)[]>([]);

  // Latest props for the animation loop without restarting it.
  const stateRef = useRef(state);
  const levelRef = useRef(getLevel);
  useEffect(() => {
    stateRef.current = state;
    levelRef.current = getLevel;
  }, [state, getLevel]);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const angles = [0, 0, 0, 0];
    const speeds = [...SPEEDS.idle];
    const wave = [0, 0, 0].map(() => ({ age: -1 }));
    let level = 0;
    let lastWave = 0;
    let t = 0;
    let last = performance.now();
    let raf = 0;
    const groups = [ring1, ring2, ring3, ring4];

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = stateRef.current;
      const motion = reduced.matches ? 0 : 1;
      t += dt * motion;

      // Smoothly ease ring speeds toward the target state.
      const target = SPEEDS[s];
      for (let i = 0; i < 4; i++) {
        speeds[i] += (target[i] - speeds[i]) * Math.min(1, dt * 3);
        angles[i] = (angles[i] + speeds[i] * dt * motion) % 360;
        groups[i].current?.setAttribute("transform", `rotate(${angles[i].toFixed(2)} ${C} ${C})`);
      }

      // Audio level: real if provided, otherwise a believable synthetic one.
      let raw = 0;
      const live = levelRef.current?.();
      if (live != null && (s === "speaking" || s === "listening")) raw = live;
      else if (s === "speaking") raw = Math.max(0, 0.42 + 0.4 * Math.sin(t * 9.3) * Math.sin(t * 2.7) + (Math.random() - 0.5) * 0.25);
      else if (s === "listening") raw = 0.12 + 0.1 * Math.abs(Math.sin(t * 3.1));
      level += (raw - level) * Math.min(1, dt * (raw > level ? 18 : 8));

      let scale = 1;
      if (s === "idle") scale = 1 + 0.04 * Math.sin(t * 1.6);
      else if (s === "listening") scale = 1 + level * 0.2;
      else if (s === "thinking") scale = 1 + 0.03 * Math.sin(t * 4.2);
      else scale = 1 + level * 0.26;
      core.current?.setAttribute("transform", `translate(${C} ${C}) scale(${scale.toFixed(4)}) translate(${-C} ${-C})`);

      const cyan = s === "listening" ? 0.75 + level * 0.25 : s === "speaking" ? 0.35 + level * 0.3 : 0.15;
      cyanGlow.current?.setAttribute("opacity", cyan.toFixed(3));

      const sh = s === "thinking" ? 0.35 + 0.35 * Math.sin(t * 6.5) : 0;
      shimmer.current?.setAttribute("opacity", Math.max(0, sh).toFixed(3));

      // Shockwaves on loud syllables.
      if (s === "speaking" && level > 0.6 && t - lastWave > 0.28 && motion) {
        const slot = wave.find((w) => w.age < 0);
        if (slot) {
          slot.age = 0;
          lastWave = t;
        }
      }
      wave.forEach((w, i) => {
        const el = waves.current[i];
        if (!el) return;
        if (w.age < 0) {
          el.setAttribute("opacity", "0");
          return;
        }
        w.age += dt;
        const p = w.age / 1.1;
        if (p >= 1) {
          w.age = -1;
          el.setAttribute("opacity", "0");
          return;
        }
        el.setAttribute("r", (92 + p * 120).toFixed(1));
        el.setAttribute("opacity", ((1 - p) * 0.7).toFixed(3));
        el.setAttribute("stroke-width", (3 * (1 - p) + 0.5).toFixed(2));
      });

      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <svg
      viewBox="0 0 400 400"
      width={size}
      height={size}
      className={cn("select-none overflow-visible", className)}
      role="img"
      aria-label={`Ultron core — ${state}`}
    >
      <defs>
        <radialGradient id={id("glow")}>
          <stop offset="0%" stopColor="#2E6BFF" stopOpacity="0.55" />
          <stop offset="55%" stopColor="#2E6BFF" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#2E6BFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id("cyan")}>
          <stop offset="0%" stopColor="#3CC8FF" stopOpacity="0.6" />
          <stop offset="60%" stopColor="#3CC8FF" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#3CC8FF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id("core")}>
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="28%" stopColor="#FFE0C2" />
          <stop offset="58%" stopColor="#FF7A1A" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#FF7A1A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id("ring3")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF7A1A" />
          <stop offset="100%" stopColor="#3CC8FF" />
        </linearGradient>
        <filter id={id("soft")} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Outer glows */}
      <circle cx={C} cy={C} r={200} fill={`url(#${id("glow")})`} />
      <circle ref={cyanGlow} cx={C} cy={C} r={185} fill={`url(#${id("cyan")})`} opacity={0.15} />

      {/* Shockwaves */}
      {[0, 1, 2].map((i) => (
        <circle
          key={i}
          ref={(el) => {
            waves.current[i] = el;
          }}
          cx={C}
          cy={C}
          r={92}
          fill="none"
          stroke={i % 2 ? "#FF7A1A" : "#3CC8FF"}
          strokeWidth={2}
          opacity={0}
        />
      ))}

      {/* Ring 1 — thin orange dashed, clockwise */}
      <g ref={ring1}>
        <circle cx={C} cy={C} r={172} fill="none" stroke="#FF7A1A" strokeWidth={1.6} pathLength={1080} strokeDasharray="46 18 8 18" opacity={0.9} />
      </g>

      {/* Ring 2 — thick cyan segments, counter-clockwise */}
      <g ref={ring2} filter={`url(#${id("soft")})`}>
        <circle cx={C} cy={C} r={150} fill="none" stroke="#3CC8FF" strokeWidth={9} pathLength={1000} strokeDasharray="130 70" opacity={0.85} />
      </g>

      {/* Ring 3 — gradient ring + 72 ticks */}
      <g ref={ring3}>
        <circle cx={C} cy={C} r={130} fill="none" stroke={`url(#${id("ring3")})`} strokeWidth={1.4} />
        {TICKS.map((tk, i) => (
          <line
            key={i}
            x1={tk.x1}
            y1={tk.y1}
            x2={tk.x2}
            y2={tk.y2}
            stroke={tk.long ? "#FF7A1A" : "#3CC8FF"}
            strokeWidth={tk.long ? 2 : 1}
            opacity={tk.long ? 1 : 0.6}
          />
        ))}
      </g>

      {/* Ring 4 — dotted white, fast */}
      <g ref={ring4}>
        <circle cx={C} cy={C} r={104} fill="none" stroke="#FFFFFF" strokeWidth={2.4} strokeLinecap="round" strokeDasharray="0.1 9" opacity={0.75} />
      </g>

      {/* Thinking shimmer */}
      <circle ref={shimmer} cx={C} cy={C} r={96} fill="none" stroke="#FFB067" strokeWidth={6} opacity={0} filter={`url(#${id("soft")})`} />

      {/* Core + eye */}
      <g ref={core}>
        <circle cx={C} cy={C} r={92} fill={`url(#${id("core")})`} />
        <circle cx={C} cy={C} r={17} fill="none" stroke="#FFFFFF" strokeWidth={3} />
        <circle cx={C} cy={C} r={5.5} fill="#FFFFFF" />
      </g>
    </svg>
  );
}
