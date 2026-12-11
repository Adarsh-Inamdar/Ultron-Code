// Technical indicators — computed in code, never by the LLM.
import type { Candle } from "./types";

export function sma(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    out.push(i >= period - 1 ? sum / period : null);
  }
  return out;
}

/** RSI with Wilder's smoothing. */
export function rsi(values: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export interface IndicatorSummary {
  last: number;
  prevClose: number;
  changePct: number;
  change52wHigh: number;
  change52wLow: number;
  sma50: number | null;
  sma200: number | null;
  rsi14: number | null;
  avgVolume20: number;
  lastVolume: number;
  trend: "uptrend" | "downtrend" | "sideways";
  support: number;
  resistance: number;
}

export function summarize(candles: Candle[]): IndicatorSummary {
  const closes = candles.map((c) => c.c);
  const n = closes.length;
  const s50 = sma(closes, 50);
  const s200 = sma(closes, 200);
  const r = rsi(closes, 14);
  const last = closes[n - 1];
  const prevClose = closes[n - 2] ?? last;
  const recent = candles.slice(-20);
  const sma50 = s50[n - 1];
  const sma200 = s200[n - 1];
  let trend: IndicatorSummary["trend"] = "sideways";
  if (sma50 != null && sma200 != null) {
    if (last > sma50 && sma50 > sma200) trend = "uptrend";
    else if (last < sma50 && sma50 < sma200) trend = "downtrend";
  }
  return {
    last,
    prevClose,
    changePct: ((last - prevClose) / prevClose) * 100,
    change52wHigh: Math.max(...candles.map((c) => c.h)),
    change52wLow: Math.min(...candles.map((c) => c.l)),
    sma50,
    sma200,
    rsi14: r[n - 1],
    avgVolume20: recent.reduce((a, c) => a + c.v, 0) / recent.length,
    lastVolume: candles[n - 1].v,
    trend,
    support: Math.min(...recent.map((c) => c.l)),
    resistance: Math.max(...recent.map((c) => c.h)),
  };
}
