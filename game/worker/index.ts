/**
 * Cloudflare Worker entry for Levi Simulator.
 *
 * Static files are served by the assets layer directly (wrangler.jsonc: run_worker_first = ["/api/*"]),
 * so this code only runs for /api/* requests:
 *   GET /api/ws?room=sirkka-1   WebSocket upgrade -> Durable Object `Room` (one per room id)
 *   GET /api/health             "ok"
 */
import { cleanRoom, DEFAULT_ROOM } from "../src/net/protocol";

export { Room } from "./room";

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
    if (url.pathname === "/api/health") return new Response("ok", { headers: { "cache-control": "no-store" } });
    if (url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
