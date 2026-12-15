// DEMO research note built purely from computed numbers.
// Phase 7 hands the same numbers to Gemini for a written note.
// Neutral wording only: no "buy/sell" calls, no promised returns.
import type { IndicatorSummary } from "./indicators";

export interface ResearchNote {
  trend: string;
  levels: string;
  momentum: string;
  risks: string;
  watch: string;
}

export function demoResearchNote(ticker: string, s: IndicatorSummary, currency: string): ResearchNote {
  const sym = currency === "INR" ? "₹" : "$";
  const p = (n: number | null) => (n == null ? "n/a" : `${sym}${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);
  const vsSma = (avg: number | null) => (avg == null ? "" : s.last > avg ? "above" : "below");
  const rsiText =
    s.rsi14 == null ? "RSI is unavailable." : s.rsi14 >= 70 ? `RSI(14) at ${s.rsi14.toFixed(0)} is in the overbought zone, which often precedes consolidation.` : s.rsi14 <= 30 ? `RSI(14) at ${s.rsi14.toFixed(0)} is in the oversold zone; selling pressure has been heavy.` : `RSI(14) at ${s.rsi14.toFixed(0)} is in a neutral range.`;
  const volRatio = s.lastVolume / s.avgVolume20;

  return {
    trend: `${ticker} closed at ${p(s.last)}, ${vsSma(s.sma50)} its 50-day average (${p(s.sma50)}) and ${vsSma(s.sma200)} its 200-day average (${p(s.sma200)}). The moving-average structure reads as ${s.trend}.`,
    levels: `Recent 20-session support sits near ${p(s.support)} and resistance near ${p(s.resistance)}. The 52-week range is ${p(s.change52wLow)} – ${p(s.change52wHigh)}.`,
    momentum: `${rsiText} The last session's volume was ${volRatio.toFixed(1)}× its 20-day average${volRatio > 1.5 ? ", a notable pickup in participation" : ""}.`,
    risks: `A close below ${p(s.support)} would weaken the current structure. Broader market moves, results announcements and sector news can override technical levels quickly.`,
    watch: `Whether price holds the 50-DMA, how volume behaves near ${p(s.resistance)}, and any upcoming earnings or corporate announcements.`,
  };
}
