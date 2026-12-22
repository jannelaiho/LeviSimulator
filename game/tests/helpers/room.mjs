import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const GAME = fileURLToPath(new URL("../..", import.meta.url));
const workers = {
  name: "cloudflare-workers",
  setup(b) {
    b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "workers", namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class DurableObject {}" }));
  },
};

/** The server's room code in Node, with what `extra` exports besides. */
export async function loadRoom(extra = "", room = "./worker/room.ts") {
  const out = await build({
    stdin: { contents: `export { Room } from ${JSON.stringify(room)};\n${extra}`, resolveDir: GAME, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    define: { __PLACE__: "undefined" },
    loader: { ".html": "text" },
    plugins: [workers],
    write: false,
    logLevel: "silent",
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}

/** A room holding only what a quest message meets on its way to the other players. */
export function questRoom(Room, conn) {
  const c = { a: { id: 7, nick: "Aino", tok: 1, s: null }, born: 0, strikes: 0, questTok: 5, questT: 1e6, ...conn };
  const sent = [];
  const counted = [];
  const struck = [];
  const room = Object.assign(Object.create(Room.prototype), {
    conns: new Map([[{}, c]]),
    st: { f: (k) => counted.push(k) },
    snow: { message: () => ({ relay: true, out: [] }) },
    snowSent: () => {},
    heaps: { hear: () => ({ relay: true, gone: [] }) },
    saveHeaps: () => {},
    roofs: { hear: () => false },
    strike: (_ws, _c, n) => struck.push(n),
    broadcast: (m) => sent.push(m),
  });
  const say = (op, qid, data, now = 1e6) => room.onQuest({}, c, ["q", op, qid, data], now);
  return { room, c, sent, counted, struck, say };
}
