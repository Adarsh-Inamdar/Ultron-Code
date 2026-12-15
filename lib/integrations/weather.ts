import "server-only";
import { listMemories } from "@/lib/integrations/memory";

export interface WeatherResult {
  city: string;
  demo?: boolean;
  temperatureC: number;
  precipitationMm: number;
  todayMaxC: number;
  todayMinC: number;
  rainProbabilityPct: number;
  summary: string;
}

/** Module I example tool: Open-Meteo geocoding + forecast (free, no key). */
export async function getWeather(cityInput?: string): Promise<WeatherResult | { error: string }> {
  let city = cityInput?.trim();
  if (!city) {
    const memories = await listMemories();
    const cityChip = memories.find((m) => /^(city|location|based in)$/i.test(m.key));
    city = cityChip?.value.trim() || "Mumbai";
  }

  try {
    const geoRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`);
    if (!geoRes.ok) throw new Error("Geocoding unavailable");
    const geo = (await geoRes.json()) as { results?: { name: string; latitude: number; longitude: number }[] };
    const p = geo.results?.[0];
    if (!p) return { error: `City not found: ${city}` };

    const wRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&current=temperature_2m,precipitation&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto`,
    );
    if (!wRes.ok) throw new Error("Forecast unavailable");
    const w = (await wRes.json()) as {
      current: { temperature_2m: number; precipitation: number };
      daily: { temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[] };
    };

    const temp = w.current.temperature_2m;
    const rainProb = w.daily.precipitation_probability_max[0] ?? 0;
    const maxC = w.daily.temperature_2m_max[0] ?? temp;
    const minC = w.daily.temperature_2m_min[0] ?? temp;

    return {
      city: p.name,
      temperatureC: temp,
      precipitationMm: w.current.precipitation,
      todayMaxC: maxC,
      todayMinC: minC,
      rainProbabilityPct: rainProb,
      summary: `${p.name}: ${temp}°C right now (high ${maxC}°C / low ${minC}°C), rain probability ${rainProb}%.`,
    };
  } catch {
    return {
      city,
      demo: true,
      temperatureC: 29,
      precipitationMm: 0,
      todayMaxC: 32,
      todayMinC: 24,
      rainProbabilityPct: 15,
      summary: `${city}: 29°C right now (high 32°C / low 24°C), 15% chance of rain (offline fallback).`,
    };
  }
}
