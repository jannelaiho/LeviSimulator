/**
 * Cloudflare Worker entry for Levi Simulator.
 *
 * Static files are served by the assets layer directly (wrangler.jsonc: run_worker_first = ["/api/*"]),
 * so this code only runs for /api/* requests (and, (rc), for paths with no file, which get a 404):
 *   GET /api/ws?room=sirkka-1   WebSocket upgrade -> Durable Object `Room` (one per room id)
 *   GET /api/health             "ok"
 *   /api/feed…                  (feed) Frostagram feed -> Durable Object `Feed` (one global instance, worker/feed.ts)
 *   /api/scores…                (scores) leaderboards -> Durable Object `Scores` (one global instance, worker/scores.ts)
 *   /api/save                   character backups under recovery codes -> Durable Object `Saves` (one global instance, worker/saves.ts)
 *   GET /stats, /api/stats      (stats) private owner dashboard (worker/stats.ts); 404 unless the STATS_KEY secret is set
 *   GET /api/weather            current weather at Levi for the live-weather flag, cached ten minutes (worker/liveWeather.ts)
 *   GET /cam/<id>               the game page opened on one webcam, with a link preview for chat apps (worker/camLink.ts)
 */
import { cleanRoom, DEFAULT_ROOM } from "../src/net/protocol";

export { Room } from "./room";
export { Feed } from "./feed";
export { Scores } from "./scores";
export { Saves } from "./saves";
import { statsRoute, statsEvent, statsFeedback, type StatsEnv } from "./stats";
import { camLink } from "./camLink";
import { liveWeather } from "./liveWeather";

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/api/ws") {
      if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket upgrade", { status: 426 });
      const origin = req.headers.get("Origin");
      if (origin) {
        const o = URL.canParse(origin) ? new URL(origin) : null;
        const local = o?.hostname === "localhost" || o?.hostname === "127.0.0.1";
        if (!o || (o.host !== url.host && !local)) return new Response("Forbidden origin", { status: 403 });
      }
      const room = cleanRoom(url.searchParams.get("room")) || DEFAULT_ROOM;
      const stub = env.ROOMS.get(env.ROOMS.idFromName(room));
      const fwd = new URL(req.url);
      fwd.search = `?room=${room}`;
      return stub.fetch(new Request(fwd.toString(), req));
    }
    if (url.pathname === "/api/feed" || url.pathname.startsWith("/api/feed/")) {
      const origin = req.headers.get("Origin");
      const o = origin && URL.canParse(origin) ? new URL(origin) : null;
      const okOrigin = !origin || (!!o && (o.host === url.host || o.hostname === "localhost" || o.hostname === "127.0.0.1"));
      if (!okOrigin) return new Response("Forbidden origin", { status: 403 });
      const cors: Record<string, string> = origin
        ? {
            "access-control-allow-origin": origin,
            "access-control-allow-headers": "content-type, x-feed-key",
            "access-control-allow-methods": "GET, POST, DELETE",
            vary: "Origin",
          }
        : {};
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-max-age": "86400" } });
      const res = await env.FEED.get(env.FEED.idFromName("global")).fetch(req);
      if (!origin) return res;
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
      return out;
    }
    if (url.pathname === "/api/scores" || url.pathname.startsWith("/api/scores/")) {
      const origin = req.headers.get("Origin");
      const o = origin && URL.canParse(origin) ? new URL(origin) : null;
      const okOrigin = !origin || (!!o && (o.host === url.host || o.hostname === "localhost" || o.hostname === "127.0.0.1"));
      if (!okOrigin) return new Response("Forbidden origin", { status: 403 });
      const cors: Record<string, string> = origin
        ? {
            "access-control-allow-origin": origin,
            "access-control-allow-headers": "content-type, x-score-key",
            "access-control-allow-methods": "GET, POST",
            vary: "Origin",
          }
        : {};
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-max-age": "86400" } });
      const res = await env.SCORES.get(env.SCORES.idFromName("global")).fetch(req);
      if (!origin) return res;
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
      return out;
    }
    if (url.pathname === "/api/save") {
      // the code travels in a header, so only this site's pages (and a local dev server) may send it here
      const origin = req.headers.get("Origin");
      const o = origin && URL.canParse(origin) ? new URL(origin) : null;
      const okOrigin = !origin || (!!o && (o.host === url.host || o.hostname === "localhost" || o.hostname === "127.0.0.1"));
      if (!okOrigin) return new Response("Forbidden origin", { status: 403 });
      const cors: Record<string, string> = origin
        ? {
            "access-control-allow-origin": origin,
            "access-control-allow-headers": "content-type, x-save-key",
            "access-control-allow-methods": "GET, PUT",
            vary: "Origin",
          }
        : {};
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-max-age": "86400" } });
      const res = await env.SAVES.get(env.SAVES.idFromName("global")).fetch(req);
      if (!origin) return res;
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
      return out;
    }
    if (url.pathname === "/api/ev") {
      const origin = req.headers.get("origin");
      if (origin && (!URL.canParse(origin) || new URL(origin).host !== url.host)) return new Response(null, { status: 204 });
      return statsEvent(req, env as StatsEnv, ctx);
    }
    if (url.pathname === "/api/feedback") {
      const origin = req.headers.get("origin");
      if (origin && (!URL.canParse(origin) || new URL(origin).host !== url.host)) return new Response(null, { status: 204 });
      return statsFeedback(req, env as StatsEnv, ctx);
    }
    if (url.pathname === "/stats" || url.pathname === "/api/stats") {
      const r = await statsRoute(req, env as StatsEnv, url.pathname);
      if (r) return r;
    }
    const cam = await camLink(req, env.ASSETS);
    if (cam) return cam;
    if (url.pathname === "/api/weather" && req.method === "GET") return liveWeather(ctx);
    if (url.pathname === "/api/health") return new Response("ok", { headers: { "cache-control": "no-store" } });
    if (url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    // a missing build file: plain 404 that is never cached (assets are only reached here when no file matched)
    if (url.pathname.startsWith("/assets/")) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
