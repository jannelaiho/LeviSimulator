import { build } from "./build.mjs";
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

/** A room without its Durable Object, with every part that does nothing; `fields` replace the ones a test watches. */
export function standRoom(Room, fields) {
  const nothing = () => {};
  return Object.assign(Object.create(Room.prototype), {
    conns: new Map(),
    held: { map: new Map(), take: () => null },
    parked: new Map(),
    history: [],
    dpHolder: null,
    st: { f: nothing, tick: nothing, join: nothing, leave: nothing },
    snow: {
      message: () => ({ relay: true, out: [] }),
      joinMessages: () => [],
      sweep: () => [],
      leave: () => [],
      lanterns: { hear: () => ({ relay: true, answer: [] }), take: () => [] },
    },
    heaps: { hear: () => ({ relay: true, gone: [] }), joinMarks: () => [] },
    roofs: { hear: () => false, joinMarks: () => [] },
    drops: { empty: true, items: [], sweep: () => [], list: () => [], vouch: () => null },
    ...fields,
  });
}

class Socket {
  sent = [];
  closed = null;
  send(s) {
    this.sent.push(JSON.parse(s));
  }
  close(code) {
    this.closed ??= code;
  }
  serializeAttachment() {}
  first(tag) {
    return this.sent.find((m) => m[0] === tag);
  }
}

/** A room that players enter the way a game does: `enter` opens a socket and says hello, with `more` = the capability bits and what follows them. */
export function openRoom(Room, held, proto) {
  globalThis.WebSocketPair = class {
    0 = new Socket();
    1 = new Socket();
  };
  globalThis.Response = class {
    constructor(_body, init) {
      Object.assign(this, init);
    }
  };
  const sockets = [];
  const nothing = () => {};
  const room = standRoom(Room, {
    ctx: {
      acceptWebSocket: (ws) => sockets.push(ws),
      getWebSockets: () => sockets,
      getWebSocketAutoResponseTimestamp: () => null,
      storage: { put: nothing, setAlarm: nothing },
    },
    held,
  });
  room.armHeld = nothing;
  const enter = async (tok, nick = "Aino", ...more) => {
    await room.fetch({ method: "GET", url: "https://levi.test/api/ws?room=levi-1", headers: { get: () => "websocket" } });
    const ws = sockets.at(-1);
    await room.webSocketMessage(ws, JSON.stringify(["h", proto, nick, [1, 2, 3, 4, 5, 0, 0], tok, [0, 0, 0, "t", 1], ...(more.length ? more : [0])]));
    return ws;
  };
  return { room, enter };
}

/** A room holding only what a quest message meets on its way to the other players. */
export function questRoom(Room, conn) {
  const c = { a: { id: 7, nick: "Aino", tok: 1, s: null }, born: 0, strikes: 0, questTok: 5, questT: 1e6, ...conn };
  const sent = [];
  const counted = [];
  const struck = [];
  const room = standRoom(Room, {
    conns: new Map([[{}, c]]),
    st: { f: (k) => counted.push(k) },
    snowSent: () => {},
    saveHeaps: () => {},
    strike: (_ws, _c, n) => struck.push(n),
    broadcast: (m) => sent.push(m),
  });
  const say = (op, qid, data, now = 1e6) => room.onQuest({}, c, ["q", op, qid, data], now);
  return { room, c, sent, counted, struck, say };
}
