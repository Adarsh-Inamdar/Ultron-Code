"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Fragment, useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Keyword highlighting for transcript captions.
 *  **text**            → orange (primary keyword)
 *  numbers/times/%/₹   → orange
 *  ~text~              → cyan (secondary keyword)
 *  Capitalised names   → cyan (not at sentence start)
 */
const TOKEN = /(\*\*[^*]+\*\*|~[^~]+~|[₹$]?\d[\d,.:]*\s?(?:%|K|M|PM|AM|pm|am|hrs?|min)?)/g;

export function Highlight({ text }: { text: string }) {
  const parts = text.split(TOKEN);
  return (
    <>
      {parts.map((p, i) => {
        if (!p) return null;
        if (p.startsWith("**")) return <span key={i} className="text-kw">{p.slice(2, -2)}</span>;
        if (p.startsWith("~")) return <span key={i} className="text-kw2">{p.slice(1, -1)}</span>;
        if (/^[₹$]?\d/.test(p)) return <span key={i} className="text-kw">{p}</span>;
        return (
          <Fragment key={i}>
            {p.split(/(\s+)/).map((w, j, arr) => {
              const prev = arr.slice(0, j).join("").trim();
              const sentenceStart = prev === "" || /[.!?:]$/.test(prev);
              return /^[A-Z][a-z]{2,}/.test(w) && !sentenceStart && j > 0 ? (
                <span key={j} className="text-kw2">{w}</span>
              ) : (
                <Fragment key={j}>{w}</Fragment>
              );
            })}
          </Fragment>
        );
      })}
    </>
  );
}

/** Reveals text word by word. */
export function useTypewriter(text: string, wps = 14) {
  const [count, setCount] = useState(0);
  const [prev, setPrev] = useState(text);
  if (prev !== text) {
    setPrev(text);
    setCount(0);
  }
  const words = text.split(/(\s+)/);
  useEffect(() => {
    if (!text) return;
    const id = window.setInterval(() => {
      setCount((c) => {
        if (c >= words.length) {
          window.clearInterval(id);
          return c;
        }
        return c + 2; // word + following space
      });
    }, 1000 / wps);
    return () => window.clearInterval(id);
  }, [text, words.length, wps]);
  return { shown: words.slice(0, count).join(""), done: count >= words.length };
}

interface CaptionProps {
  you?: string;
  reply?: string;
  thinking?: boolean;
  className?: string;
}

export function Caption({ you, reply = "", thinking, className }: CaptionProps) {
  const { shown, done } = useTypewriter(reply);
  return (
    <div className={cn("flex w-full max-w-2xl flex-col items-center gap-2.5 text-center", className)}>
      <AnimatePresence mode="popLayout">
        {you && (
          <motion.div
            key={`you-${you}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="glass rounded-full! px-4 py-1.5 font-heading text-sm font-medium text-mist"
          >
            <span className="hud-label mr-2 text-ion">You</span>
            {you}
          </motion.div>
        )}
      </AnimatePresence>
      {(thinking || reply) && (
        <div className="glass rounded-[26px]! px-5 py-3 font-heading text-base font-bold leading-snug text-white sm:text-lg">
          {thinking && !reply ? (
            <span className="shimmer-text">Ultron soch raha hai…</span>
          ) : (
            <>
              <Highlight text={shown} />
              {!done && <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-ember" />}
            </>
          )}
        </div>
      )}
    </div>
  );
}
