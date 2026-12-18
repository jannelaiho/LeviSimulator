const URL_ =
  "https://api.open-meteo.com/v1/forecast?latitude=67.8&longitude=24.8&current=temperature_2m,wind_speed_10m,wind_direction_10m,snowfall,cloud_cover,weather_code&wind_speed_unit=ms&timezone=GMT";
const TTL_S = 600;

export async function liveWeather(ctx: ExecutionContext): Promise<Response> {
  const cache = caches.default;
  const key = new Request("https://levi.invalid/live-weather");
  const hit = await cache.match(key);
  if (hit) return hit;
  try {
    const up = await fetch(URL_, { headers: { accept: "application/json" } });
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
    const res = new Response(body, { headers: { "content-type": "application/json", "cache-control": `public, max-age=${TTL_S}` } });
    ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch {
    return new Response("Weather unavailable", { status: 502, headers: { "cache-control": "no-store" } });
  }
}
