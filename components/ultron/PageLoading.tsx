import { UltronCore } from "./UltronCore";

export function PageLoading() {
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <div className="flex flex-col items-center gap-3">
        <UltronCore state="thinking" size={120} />
        <span className="hud-label shimmer-text">Loading module…</span>
      </div>
    </div>
  );
}
