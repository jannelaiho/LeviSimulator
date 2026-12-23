// The Worker's own objects in Node: a database in memory, the production limits, and a clock that the test moves.
import { build } from "./build.mjs";
import { DatabaseSync } from "node:sqlite";
import "./shortStacks.mjs";

export async function loadWorker(contents) {
  const out = await build({
    stdin: { contents, resolveDir: new URL("../..", import.meta.url).pathname, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "neutral",
    write: false,
    logLevel: "silent",
    loader: { ".html": "text" },
    plugins: [
      {
        name: "cloudflare",
        setup(b) {
          b.onResolve({ filter: /^cloudflare:workers$/ }, (a) => ({ path: a.path, namespace: "cf" }));
          b.onLoad({ filter: /.*/, namespace: "cf" }, () => ({
            contents: "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }",
          }));
        },
      },
    ],
  });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
}

export function memorySql(db = new DatabaseSync(":memory:")) {
  const count = { writes: 0 };
  const sql = {
    databaseSize: 0,
    exec(q, ...args) {
      const before = Number(db.prepare("SELECT total_changes() AS n").get().n);
      const rows = db.prepare(q).all(...args.map((a) => (a instanceof ArrayBuffer ? new Uint8Array(a) : a)));
      const rowsWritten = Number(db.prepare("SELECT total_changes() AS n").get().n) - before;
      count.writes += rowsWritten;
      return {
        toArray: () => rows,
        one: () => {
          if (rows.length !== 1) throw new Error(`one(): ${rows.length} rows`);
          return rows[0];
        },
        rowsWritten,
        [Symbol.iterator]: () => rows[Symbol.iterator](),
      };
    },
  };
  return { db, sql, count };
}

/** An object's surroundings. `told` collects what it sends to rooms, as [room, message]. */
export function surroundings(env = {}) {
  const store = memorySql();
  const told = [];
  const ROOMS = {
    idFromName: (name) => name,
    get: (name) => ({
      fetch: async (_url, init) => {
        if (init?.body) told.push([name, JSON.parse(init.body)]);
        return new Response("[]");
      },
    }),
  };
  return { ...store, told, ctx: { storage: { sql: store.sql, transactionSync: (fn) => fn() }, waitUntil() {} }, env: { ROOMS, ...env } };
}

export function clock(start) {
  const real = Date.now;
  let now = start;
  Date.now = () => now;
  return { pass: (ms) => (now += ms), now: () => now, stop: () => (Date.now = real) };
}

/** A body sent in pieces without saying how long it is; `read` tells how much was taken. */
export function endlessBody(piece = 64 * 1024, pieces = 1000) {
  const at = { read: 0 };
  let n = 0;
  const body = new ReadableStream(
    {
      pull(c) {
        if (n++ >= pieces) return c.close();
        at.read += piece;
        c.enqueue(new Uint8Array(piece).fill(97));
      },
    },
    { highWaterMark: 0 },
  );
  return { body, at };
}
