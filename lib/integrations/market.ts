import "server-only";
import type { Candle, IntegrationMode, NewsItem, StockSnapshot } from "@/lib/types";
import { mockSnapshot } from "./mocks/market";

// Research data only. This adapter must never place orders or talk to a broker.
export interface MarketAdapter {
  mode: IntegrationMode;
  getSnapshot(ticker: string, exchange: string): Promise<StockSnapshot>;
}

const snapshotCache = new Map<string, { data: StockSnapshot; expiresAt: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function formatProviderSymbol(ticker: string, exchange: string): string {
  const clean = ticker.trim().toUpperCase();
  if (exchange === "NSE" && !clean.includes(".")) return `${clean}.NS`;
  if (exchange === "BSE" && !clean.includes(".")) return `${clean}.BSE`;
  return clean;
}

const mock: MarketAdapter = {
  mode: "demo",
  async getSnapshot(ticker, exchange) {
    return mockSnapshot(ticker, exchange);
  },
};

export function getMarket(): MarketAdapter {
  const apiKey = process.env.MARKET_API_KEY?.trim();
  const provider = process.env.MARKET_PROVIDER?.trim().toLowerCase() || "alphavantage";
  if (!apiKey || provider !== "alphavantage") return mock;

  return {
    mode: "live",
    async getSnapshot(ticker, exchange) {
      const cacheKey = `${ticker.toUpperCase()}:${exchange.toUpperCase()}`;
      const hit = snapshotCache.get(cacheKey);
      if (hit && hit.expiresAt > Date.now()) return hit.data;

      const symbol = formatProviderSymbol(ticker, exchange);
      const url = `https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(symbol)}&outputsize=full&apikey=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Market API error (${res.status})`);
      const json = (await res.json()) as {
        "Time Series (Daily)"?: Record<string, Record<string, string>>;
        Note?: string;
        Information?: string;
        "Error Message"?: string;
      };

      const series = json["Time Series (Daily)"];
      if (!series) {
        if (json.Note || json.Information) {
          throw new Error("Market data API rate limit reached. Try again in a minute.");
        }
        throw new Error(json["Error Message"] || `Ticker not found: ${symbol}`);
      }

      const candles: Candle[] = Object.entries(series)
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-260)
        .map(([date, bar]) => ({
          t: date,
          o: Number(bar["1. open"]),
          h: Number(bar["2. high"]),
          l: Number(bar["3. low"]),
          c: Number(bar["4. close"]),
          v: Number(bar["5. volume"]),
        }));

      let news: NewsItem[] = [];
      try {
        const newsRes = await fetch(
          `https://www.alphavantage.co/query?function=NEWS_SENTIMENT&tickers=${encodeURIComponent(ticker.toUpperCase())}&limit=5&apikey=${encodeURIComponent(apiKey)}`,
        );
        if (newsRes.ok) {
          const nj = (await newsRes.json()) as {
            feed?: { title: string; source: string; time_published: string; url?: string }[];
          };
          news = (nj.feed ?? []).slice(0, 5).map((item) => ({
            title: item.title,
            source: item.source,
            publishedAt: item.time_published
              ? `${item.time_published.slice(0, 4)}-${item.time_published.slice(4, 6)}-${item.time_published.slice(6, 8)}T${item.time_published.slice(9, 11)}:${item.time_published.slice(11, 13)}:00Z`
              : new Date().toISOString(),
            url: item.url,
          }));
        }
      } catch {
        news = [];
      }

      const snap: StockSnapshot = {
        ticker: ticker.toUpperCase(),
        exchange: exchange.toUpperCase(),
        name: `${ticker.toUpperCase()} (${exchange.toUpperCase()})`,
        currency: exchange === "NSE" || exchange === "BSE" ? "INR" : "USD",
        candles,
        news,
      };
      snapshotCache.set(cacheKey, { data: snap, expiresAt: Date.now() + CACHE_TTL_MS });
      return snap;
    },
  };
}
