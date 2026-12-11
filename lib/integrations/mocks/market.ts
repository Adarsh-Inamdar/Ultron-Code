import type { Candle, NewsItem, StockSnapshot } from "@/lib/types";
import { ymdIST } from "@/lib/time";
import { daySeed, hashString, mulberry32 } from "./random";

const KNOWN: Record<string, { name: string; base: number; currency: string }> = {
  RELIANCE: { name: "Reliance Industries", base: 2900, currency: "INR" },
  TCS: { name: "Tata Consultancy Services", base: 4100, currency: "INR" },
  INFY: { name: "Infosys", base: 1850, currency: "INR" },
  HDFCBANK: { name: "HDFC Bank", base: 1700, currency: "INR" },
  NVDA: { name: "NVIDIA Corp", base: 140, currency: "USD" },
  AAPL: { name: "Apple Inc", base: 230, currency: "USD" },
  MSFT: { name: "Microsoft Corp", base: 440, currency: "USD" },
};

const isIndian = (exchange: string) => exchange === "NSE" || exchange === "BSE";

/** Random-walk OHLCV with drift + regime changes — ~260 trading sessions. */
export function mockSnapshot(ticker: string, exchange: string): StockSnapshot {
  const t = ticker.toUpperCase();
  const meta = KNOWN[t] ?? { name: `${t} (demo)`, base: 100 + (hashString(t) % 900), currency: isIndian(exchange) ? "INR" : "USD" };
  const rnd = mulberry32(hashString(t) ^ daySeed());

  const candles: Candle[] = [];
  let price = meta.base * (0.8 + rnd() * 0.2);
  let drift = (rnd() - 0.45) * 0.002;
  const days: Date[] = [];
  for (let d = 0; days.length < 260; d++) {
    const date = new Date(Date.now() - d * 86400000);
    const wd = date.getDay();
    if (wd !== 0 && wd !== 6) days.unshift(date);
  }
  days.forEach((date, i) => {
    if (i % 60 === 0) drift = (rnd() - 0.45) * 0.003;
    const vol = 0.012 + rnd() * 0.012;
    const o = price * (1 + (rnd() - 0.5) * vol * 0.6);
    const c = o * (1 + drift + (rnd() - 0.5) * vol * 2);
    const h = Math.max(o, c) * (1 + rnd() * vol * 0.8);
    const l = Math.min(o, c) * (1 - rnd() * vol * 0.8);
    const v = Math.round((isIndian(exchange) ? 4_000_000 : 40_000_000) * (0.6 + rnd() * 0.9));
    candles.push({ t: ymdIST(date), o: round(o), h: round(h), l: round(l), c: round(c), v });
    price = c;
  });

  const news: NewsItem[] = [
    { title: `${meta.name} shares in focus as quarterly results approach`, source: "Demo Wire", publishedAt: new Date(Date.now() - 3 * 3600000).toISOString() },
    { title: `Analysts debate valuation after recent move in ${t}`, source: "Demo Markets", publishedAt: new Date(Date.now() - 20 * 3600000).toISOString() },
    { title: `Sector update: ${isIndian(exchange) ? "Nifty" : "Nasdaq"} heavyweights mixed in volatile session`, source: "Demo Daily", publishedAt: new Date(Date.now() - 46 * 3600000).toISOString() },
  ];

  return { ticker: t, exchange, name: meta.name, currency: meta.currency, candles, news };
}

const round = (n: number) => Math.round(n * 100) / 100;
