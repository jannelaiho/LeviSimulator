/**
 * Static files are served by the assets layer (wrangler.jsonc run_worker_first = ["/api/*"]), so this code only
 * runs for /api/* requests and for paths with no file, which get a 404.
 */
import { cleanRoom, DEFAULT_ROOM } from "../src/net/protocol";

export { Room } from "./room";
export { Feed } from "./feed";
export { Scores } from "./scores";
export { Saves } from "./trial";
import { trialRoute } from "./trial";
import { statsRoute, statsEvent, statsFeedback, type StatsEnv } from "./stats";
import { moderateRoute, type ModEnv } from "./moderate";
import { camLink } from "./camLink";
import { liveWeather } from "./liveWeather";
import { type ModelEnv, villagerRoute } from "./villager";
import { Buckets, localTest, netOfReq } from "./limits";
import { err } from "./reply";

const ASK_BURST = 300;
const ASK_REFILL_MS = 200;
const SOCKET_BURST = 80;
const SOCKET_REFILL_MS = 1000;
const asks = new Buckets();
const sockets = new Buckets();

interface Door {
  at(path: string): boolean;
  object(env: Env): DurableObjectNamespace;
  key: string;
  methods: string;
}

const DOORS: readonly Door[] = [
  { at: (p) => p === "/api/feed" || p.startsWith("/api/feed/"), object: (env) => env.FEED, key: "x-feed-key", methods: "GET, POST, DELETE" },
  { at: (p) => p === "/api/scores" || p.startsWith("/api/scores/"), object: (env) => env.SCORES, key: "x-score-key", methods: "GET, POST" },
  // the code travels in a header, so only this site's pages (and a local dev server) may send it here
  { at: (p) => p === "/api/save", object: (env) => env.SAVES, key: "x-save-key", methods: "GET, PUT" },
];

function welcome(origin: string | null, url: URL): boolean {
  if (!origin) return true;
  const o = URL.canParse(origin) ? new URL(origin) : null;
  return !!o && (o.host === url.host || o.hostname === "localhost" || o.hostname === "127.0.0.1");
}

async function behindDoor(req: Request, url: URL, env: Env, door: Door): Promise<Response> {
  const origin = req.headers.get("Origin");
  if (!welcome(origin, url)) return new Response("Forbidden origin", { status: 403 });
  const cors: Record<string, string> = origin
    ? {
        "access-control-allow-origin": origin,
        "access-control-allow-headers": `content-type, ${door.key}`,
        "access-control-allow-methods": door.methods,
        vary: "Origin",
      }
    : {};
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "access-control-max-age": "86400" } });
  const res =
    localTest(env) || asks.take(netOfReq(req), ASK_BURST, ASK_REFILL_MS, Date.now())
      ? await door.object(env).get(door.object(env).idFromName("global")).fetch(req)
      : err(429, "Lots of requests from your network. Try again in a bit.");
  if (!origin) return res;
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/api/ws") {
      if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected a WebSocket upgrade", { status: 426 });
      if (!welcome(req.headers.get("Origin"), url)) return new Response("Forbidden origin", { status: 403 });
      if (!localTest(env) && !sockets.take(netOfReq(req), SOCKET_BURST, SOCKET_REFILL_MS, Date.now())) return new Response("Too many tries", { status: 429 });
      const room = cleanRoom(url.searchParams.get("room")) || DEFAULT_ROOM;
      const stub = env.ROOMS.get(env.ROOMS.idFromName(room));
      const fwd = new URL(req.url);
      fwd.search = `?room=${room}`;
      return stub.fetch(new Request(fwd.toString(), req));
    }
    for (const d of DOORS) if (d.at(url.pathname)) return behindDoor(req, url, env, d);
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
    if (url.pathname === "/api/moderate" || url.pathname.startsWith("/api/moderate/")) return moderateRoute(req, env as ModEnv, url);
    const cam = await camLink(req, env.ASSETS);
    if (cam) return cam;
    if (url.pathname === "/api/weather" && req.method === "GET") return liveWeather(ctx);
    if (url.pathname === "/api/villager") {
      if (!welcome(req.headers.get("Origin"), url)) return new Response("Forbidden origin", { status: 403 });
      return villagerRoute(req, env as ModelEnv);
    }
    if (url.pathname === "/api/rescue") return trialRoute(req, env as never, url);
    if (url.pathname === "/api/health") return new Response("ok", { headers: { "cache-control": "no-store" } });
    if (url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    // a missing build file: plain 404 that is never cached (assets are only reached here when no file matched)
    if (url.pathname.startsWith("/assets/")) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
