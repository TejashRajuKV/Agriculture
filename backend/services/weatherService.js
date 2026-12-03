// Rain forecast for a place and day, from the free Open-Meteo service (no key). Used to warn a farmer that
// wet weather is likely on a day they are due somewhere. Any failure returns null: no forecast, no warning.
const CACHE_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 4000;
const cache = new Map(); // "lat,lng" -> { at, byDate }

export const clearWeatherCache = () => cache.clear();
export const advisoryUrl = 'https://mausam.imd.gov.in/responsive/agromet_adv_ser_district_current_en.php';

const enabled = () => process.env.DISABLE_WEATHER !== '1';

// Returns { rainChancePercent, rainMm } for 'YYYY-MM-DD' (within the next 7 days), or null
export const rainForecast = async (lat, lng, date) => {
  if (!enabled() || lat == null || lng == null) return null;
  const key = `${Number(lat).toFixed(2)},${Number(lng).toFixed(2)}`;
  let hit = cache.get(key);
  if (!hit || Date.now() - hit.at > CACHE_MS) {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${Number(lat).toFixed(2)}&longitude=${Number(lng).toFixed(2)}&daily=precipitation_probability_max,precipitation_sum&timezone=Asia%2FKolkata&forecast_days=8`;
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) return null;
      const json = await res.json();
      const times = json?.daily?.time;
      if (!Array.isArray(times)) return null;
      const byDate = new Map(times.map((d, i) => [d, { rainChancePercent: json.daily.precipitation_probability_max?.[i] ?? null, rainMm: json.daily.precipitation_sum?.[i] ?? null }]));
      hit = { at: Date.now(), byDate };
      cache.set(key, hit);
    } catch {
      return null;
    }
  }
  const day = hit.byDate.get(date);
  return day && day.rainChancePercent != null ? { ...day, fetchedAt: new Date(hit.at).toISOString() } : null;
};
