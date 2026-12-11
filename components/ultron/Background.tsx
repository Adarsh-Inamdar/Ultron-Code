import { mulberry32 } from "@/lib/integrations/mocks/random";

// Deterministic so server and client render the same particles.
const rnd = mulberry32(7);
const PARTICLES = Array.from({ length: 40 }, (_, i) => {
  const size = 1.5 + rnd() * 2.5;
  return {
    left: `${(rnd() * 100).toFixed(2)}%`,
    size,
    color: i % 2 ? "#FF7A1A" : "#3CC8FF",
    duration: `${(14 + rnd() * 18).toFixed(1)}s`,
    delay: `${(-rnd() * 30).toFixed(1)}s`,
    dx: `${((rnd() - 0.5) * 80).toFixed(0)}px`,
  };
});

/** Fixed, GPU-cheap backdrop: glows, perspective grid floor, particles, vignette. */
export function Background() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[var(--bg)]">
      <div className="bg-glow bg-glow--orange" />
      <div className="bg-glow bg-glow--blue" />
      <div className="bg-floor">
        <div className="bg-floor__plane" />
      </div>
      {PARTICLES.map((p, i) => (
        <span
          key={i}
          className="bg-particle"
          style={
            {
              left: p.left,
              width: p.size,
              height: p.size,
              background: p.color,
              boxShadow: `0 0 ${p.size * 4}px ${p.color}`,
              animationDuration: p.duration,
              animationDelay: p.delay,
              "--dx": p.dx,
            } as React.CSSProperties
          }
        />
      ))}
      <div className="bg-vignette" />
    </div>
  );
}
