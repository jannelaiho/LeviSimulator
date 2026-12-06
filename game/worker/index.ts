/**
 * Cloudflare Worker entry for Levi Simulator.
 *
 * Static files are served by the assets layer directly (wrangler.jsonc: run_worker_first = ["/api/*"]),
 * so this code only runs for /api/* requests (and, (rc), for paths with no file, which get a 404):
 *   GET /api/ws?room=sirkka-1   WebSocket upgrade -> Durable Object `Room` (one per room id)
 *   GET /api/health             "ok"
 *   /api/feed…                  (feed) Frostagram feed -> Durable Object `Feed` (one global instance, worker/feed.ts)
 *   /api/scores…                (scores) leaderboards -> Durable Object `Scores` (one global instance, worker/scores.ts)
 *   GET /stats, /api/stats      (stats) private owner dashboard (worker/stats.ts); 404 unless the STATS_KEY secret is set
 */
import { cleanRoom, DEFAULT_ROOM } from "../src/net/protocol";

export { Room } from "./room";
export { Feed } from "./feed"; // (feed) global Frostagram feed DO
export { Scores } from "./scores"; // (scores) global leaderboards DO
import { statsRoute, type StatsEnv } from "./stats"; // (stats)

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/api/ws") {
      if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket upgrade", { status: 426 });
      // Only our own pages (or local dev) may open game sockets.
      const origin = req.headers.get("Origin");
      if (origin) {
        // (mpsync) a malformed / opaque origin ("null" from sandboxed frames) is a 403, not a 500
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
    // (feed) Frostagram feed: /api/feed and /api/feed/* -> the one global Feed DO (worker/feed.ts)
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
    // (scores) leaderboards: /api/scores and /api/scores/* -> the one global Scores DO (worker/scores.ts)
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
    // (stats) owner dashboard: key-checked, no-store, noindex (worker/stats.ts)
    if (url.pathname === "/stats" || url.pathname === "/api/stats") {
      const r = await statsRoute(req, env as unknown as StatsEnv, url.pathname);
      if (r) return r;
    }
    if (url.pathname === "/api/health") return new Response("ok", { headers: { "cache-control": "no-store" } });
    if (url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    // (rc) a missing build file: plain 404 that is never cached (assets are only reached here when no file matched)
    if (url.pathname.startsWith("/assets/")) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
