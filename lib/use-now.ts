"use client";

import { useSyncExternalStore } from "react";

const subscribers = new Map<number, (cb: () => void) => () => void>();

function subscribeEvery(ms: number) {
  let fn = subscribers.get(ms);
  if (!fn) {
    fn = (cb: () => void) => {
      const id = window.setInterval(cb, ms);
      return () => window.clearInterval(id);
    };
    subscribers.set(ms, fn);
  }
  return fn;
}

/** Current time (ms), refreshed every `ms`. Returns 0 during SSR/hydration. */
export function useNow(ms = 1000) {
  return useSyncExternalStore(
    subscribeEvery(ms),
    () => Math.floor(Date.now() / ms) * ms,
    () => 0,
  );
}
