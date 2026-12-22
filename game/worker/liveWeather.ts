import { place } from "../src/place/index.ts";

const URL_ = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,wind_speed_10m,wind_direction_10m,snowfall,cloud_cover,weather_code&wind_speed_unit=ms&timezone=GMT`;
const TTL_S = 600;
const DOWN_MS = 60_000;

let memo: { body: string; until: number } | null = null;
let downUntil = 0;

const reply = (body: string) => new Response(body, { headers: { "content-type": "application/json", "cache-control": `public, max-age=${TTL_S}` } });

const nothing = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

export async function liveWeather(ctx: ExecutionContext): Promise<Response> {
  if (memo && memo.until > Date.now()) return reply(memo.body);
  const cache = caches.default;
  const key = new Request("https://levi.invalid/live-weather");
  const hit = await cache.match(key);
  if (hit) {
    memo = { body: await hit.clone().text(), until: Date.now() + TTL_S * 1000 };
    return hit;
  }
  if (downUntil > Date.now()) return nothing();
  try {
    const up = await fetch(URL_, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(5000) });
    if (!up.ok) throw new Error(String(up.status));
    const c = ((await up.json()) as { current?: Record<string, number> }).current;
    if (!c) throw new Error("no current");
    const body = JSON.stringify({
      tempC: c.temperature_2m,
      windMs: c.wind_speed_10m,
      windFromDeg: c.wind_direction_10m,
      snowCm: c.snowfall,
      cloud: c.cloud_cover,
      code: c.weather_code,
      at: Date.now(),
    });
    memo = { body, until: Date.now() + TTL_S * 1000 };
    const res = reply(body);
    ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch (e) {
    console.warn("[weather] the forecast did not arrive", e);
    downUntil = Date.now() + DOWN_MS;
    return nothing();
  }
}
