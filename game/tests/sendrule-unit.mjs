import { build } from "esbuild";
import { installStorageStub } from "./helpers/browser.mjs";

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

installStorageStub();
let now = 1000;
performance.now = () => now;
const sockets = [];
const ticks = [];
globalThis.window = { setTimeout: () => 0, setInterval: (f) => ticks.push(f), addEventListener() {} };
globalThis.document = { addEventListener() {}, visibilityState: "visible" };
globalThis.location = { search: "", protocol: "https:", host: "levi.test" };
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 1;
  sent = [];
  constructor() {
    sockets.push(this);
  }
  send(m) {
    this.sent.push(m);
  }
  close() {}
};

const out = await build({
  stdin: {
    contents: `export { NetClient } from "./src/net/client.ts"; export { isAlone, stateDue } from "./src/net/sendRule.ts"; export { FX_AUDIENCE, FX_TALK, SERVER_FX, helloFx } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { NetClient, isAlone, stateDue, FX_AUDIENCE, FX_TALK, SERVER_FX, helloFx } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

ok((SERVER_FX & FX_AUDIENCE) !== 0 && helloFx(FX_AUDIENCE) === FX_AUDIENCE, "the server announces and keeps the audience bit");
ok(isAlone(FX_AUDIENCE, 0, 0), "nobody else in the room is alone");
ok(!isAlone(FX_AUDIENCE, 1, 0) && !isAlone(FX_AUDIENCE, 0, 1), "a player or a webcam watcher is company");
ok(!isAlone(FX_TALK, 0, 0), "an older server that says nothing about watchers never counts as an empty room");
ok(stateDue(true, 100, false) && !stateDue(false, 100, false), "in company every change goes out, and nothing without one");
ok(!stateDue(true, 2900, true) && stateDue(true, 3000, true), "alone a change waits three seconds");
ok(stateDue(false, 20_001, true) && stateDue(false, 20_001, false), "the keepalive goes out either way");

const seen = [];
const statuses = [];
const nc = new NetClient({ welcome() {}, states() {}, watchers: (n) => seen.push(n), status: (s, why) => statuses.push(`${s} ${why}`.trim()) }, () => [
  "P",
  [0, 0, 0],
]);
const hear = (m) => sockets.at(-1).onmessage({ data: typeof m === "string" ? m : JSON.stringify(m) });
const later = (ms, answer) => {
  for (let t = 0; t < ms; t += 4000) {
    now += 4000;
    if (nc.status !== "offline") ticks.at(-1)();
    if (nc.status !== "offline") hear("pong");
    if (answer && nc.status !== "offline") hear(answer);
  }
};
nc.start();
sockets.at(-1).onopen();
later(20_000);
ok(nc.status === "offline" && statuses.at(-1) === "offline no answer", "a socket that opens but never gets a welcome counts as offline, pongs or not");

nc.start();
sockets.at(-1).onopen();
hear(["w", { room: "levi" }]);
ok(nc.status === "online", "a welcome puts it online");
hear(["E", 2]);
hear(["E", "x"]);
ok(seen.length === 1 && seen[0] === 2, "the watcher count is heard, and nonsense is not");
later(60_000);
ok(nc.status === "online", "a player who sends nothing is owed nothing");
nc.beforeSend = () => nc.send(["s", 1]);
nc.send(["c", "hi"]);
ok(
  sockets
    .at(-1)
    .sent.slice(-2)
    .map((m) => JSON.parse(m)[0])
    .join() === "s,c",
  "another message is preceded by the state it is checked against",
);
nc.beforeSend = null;
hear(["S", 1, []]);
nc.send(["s", 1]);
later(12_000, ["S", 1, []]);
ok(nc.status === "online", "an answered state keeps it online");
nc.send(["s", 1]);
later(20_000);
ok(nc.status === "offline" && statuses.at(-1) === "offline no answer", "a room that stops answering counts as offline although pongs still come");
nc.stop();

if (bad) process.exit(1);
