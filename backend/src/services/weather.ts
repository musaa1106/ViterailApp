import { config } from "../config";
import { hhmm, localDate, sunTimes } from "../lib/sun";

/** Approximate centroids for the 5 regencies/cities of DIY. */
export const REGENCIES: Record<string, { lat: number; lng: number }> = {
  Sleman: { lat: -7.7166, lng: 110.3556 },
  Yogyakarta: { lat: -7.7956, lng: 110.3695 },
  Bantul: { lat: -7.8881, lng: 110.3289 },
  Gunungkidul: { lat: -7.9655, lng: 110.6013 },
  "Kulon Progo": { lat: -7.8267, lng: 110.1641 },
};

export const externalApisEnabled = () => process.env.EXTERNAL_APIS !== "off" && process.env.NODE_ENV !== "test";

interface Hourly {
  time: string[];
  temperature_2m: number[];
  precipitation_probability: number[];
  relative_humidity_2m?: number[];
}

interface Forecast {
  current?: { temperature_2m: number; relative_humidity_2m: number; wind_speed_10m: number; weather_code: number };
  hourly?: Hourly;
}

const cache = new Map<string, { at: number; data: Forecast | null }>();

async function fetchForecast(lat: number, lng: number): Promise<Forecast | null> {
  if (!externalApisEnabled()) return null;
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit.data;
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code` +
    `&hourly=temperature_2m,precipitation_probability&forecast_days=1&timezone=Asia%2FJakarta`;
  let data: Forecast | null = null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (res.ok) data = (await res.json()) as Forecast;
  } catch {
    data = null;
  }
  cache.set(key, { at: Date.now(), data });
  return data;
}

const WMO: Record<number, string> = {
  0: "Clear",
  1: "Mostly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  51: "Drizzle",
  61: "Light rain",
  63: "Rain",
  65: "Heavy rain",
  80: "Rain showers",
  95: "Thunderstorm",
};

const windLabel = (kmh: number) => (kmh < 6 ? "calm" : kmh < 20 ? "light wind" : kmh < 39 ? "breezy" : "strong wind");

/**
 * Conditions card on Home and "Best time today" on Route Detail.
 * Best time = the coolest, driest 2-hour daylight window, defaulting to just after sunrise.
 */
export async function getConditions(regency = "Sleman", now = new Date()) {
  const where = REGENCIES[regency] ?? config.region;
  const tz = config.region.tzOffsetHours;
  const today = localDate(now, tz);
  const { sunrise, sunset } = sunTimes(new Date(today.getTime() + 12 * 3_600_000), where.lat, where.lng);
  const forecast = await fetchForecast(where.lat, where.lng);

  // Candidate 2h windows starting every 30 min between sunrise and (sunset - 2h).
  const roundTo30 = (d: Date) => new Date(Math.round(d.getTime() / 1_800_000) * 1_800_000);
  let bestStart = roundTo30(sunrise);
  let rainWarning: string | null = null;
  const hourly = forecast?.hourly;
  if (hourly) {
    const hourAt = (d: Date) => {
      const localHour = new Date(d.getTime() + tz * 3_600_000).getUTCHours();
      return Math.min(hourly.time.length - 1, localHour);
    };
    let bestScore = Infinity;
    for (let t = roundTo30(sunrise).getTime(); t <= sunset.getTime() - 2 * 3_600_000; t += 1_800_000) {
      const h = hourAt(new Date(t));
      const temp = (hourly.temperature_2m[h] + hourly.temperature_2m[Math.min(h + 1, 23)]) / 2;
      const rain = Math.max(hourly.precipitation_probability[h] ?? 0, hourly.precipitation_probability[Math.min(h + 1, 23)] ?? 0);
      const score = temp + rain * 0.2 + (t - sunrise.getTime()) / 36_000_000; // slight bias to early
      if (score < bestScore) {
        bestScore = score;
        bestStart = new Date(t);
      }
    }
    const firstRainy = hourly.precipitation_probability.findIndex((p, i) => p >= 60 && i >= hourAt(now));
    if (firstRainy >= 0) {
      rainWarning = `Rain likely after ${String(firstRainy).padStart(2, "0")}:00 — gravel routes may be slippery`;
    }
  }
  const bestEnd = new Date(bestStart.getTime() + 2 * 3_600_000);
  const cur = forecast?.current;

  return {
    regency,
    date: today.toISOString().slice(0, 10),
    temperatureC: cur ? Math.round(cur.temperature_2m) : null,
    summary: cur ? (WMO[cur.weather_code] ?? "Mixed conditions") : null,
    humidityPct: cur?.relative_humidity_2m ?? null,
    wind: cur ? windLabel(cur.wind_speed_10m) : null,
    sunrise: hhmm(sunrise, tz),
    sunset: hhmm(sunset, tz),
    bestTime: { start: hhmm(bestStart, tz), end: hhmm(bestEnd, tz) },
    rainWarning,
    source: forecast ? "open-meteo" : "astronomical-only",
  };
}
