import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { guardWrites, isLocal, isWrite, liveSettings, refuseWrites, withoutRoom } from "./e2e/helpers/liveGuard.mjs";
import { hudLive } from "./e2e/lib.mjs";

const LIVE = "https://game.example";
assert.ok(isLocal("http://127.0.0.1:8787") && isLocal("http://localhost:1") && !isLocal(LIVE));

assert.ok(isWrite("POST", `${LIVE}/api/scores?room=a`));
assert.ok(isWrite("PUT", `${LIVE}/api/save`));
assert.ok(!isWrite("GET", `${LIVE}/api/scores/summary`));
assert.ok(!isWrite("POST", `${LIVE}/elsewhere`));

const routes = [];
const pageSide = {};
const context = {
  route: async (match, handle) => routes.push({ match, handle }),
  exposeBinding: async (name, call) => (pageSide[name] = call),
  addInitScript: async (script) => (pageSide.script = script),
};
const browser = { newContext: async (options) => ({ options, ...context }) };
const guard = guardWrites(browser);
assert.deepEqual((await browser.newContext({ hasTouch: true })).options, { hasTouch: true });
assert.equal(routes.length, 1, "a context opened later is guarded too");
const [{ match, handle }] = routes;
assert.ok(match(new URL(`${LIVE}/api/feed`)) && !match(new URL(`${LIVE}/assets/a.js`)));
const send = async (method, path) => {
  let end = null;
  await handle({
    request: () => ({ method: () => method, url: () => LIVE + path }),
    continue: async ({ url }) => (end = url),
    abort: async () => (end = "held"),
  });
  return end;
};
assert.equal(await send("GET", "/api/weather?room=a"), `${LIVE}/api/weather?room=a`);
assert.equal(await send("GET", "/api/feed?room=a&n=5"), `${LIVE}/api/feed?n=5`);
assert.equal(withoutRoom(`${LIVE}/api/scores/board?room=a&b=x`), `${LIVE}/api/scores/board?b=x`);
assert.equal(guard.take(), null);
assert.equal(await send("POST", "/api/scores?room=a"), "held");
assert.equal(await send("POST", "/api/scores?room=a"), "held");
assert.equal(guard.take(), "NOT SENT to the live game: POST /api/scores");
assert.equal(guard.take(), null);

assert.equal(pageSide.script, refuseWrites);
const sent = [];
Object.defineProperty(globalThis, "navigator", { value: { sendBeacon: (to) => !!sent.push(to) }, configurable: true });
globalThis.location = { href: `${LIVE}/?room=a` };
globalThis.window = { fetch: async (to) => sent.push(to), __heldBack: (what) => pageSide.__heldBack(null, what) };
refuseWrites();
await assert.rejects(window.fetch("/api/save", { method: "PUT", keepalive: true }), TypeError);
await assert.rejects(window.fetch(new Request(`${LIVE}/api/feed`, { method: "POST" })), TypeError);
assert.equal(navigator.sendBeacon("/api/ev", "{}"), false);
assert.deepEqual(sent, []);
assert.equal(guard.take(), "NOT SENT to the live game: PUT /api/save, POST /api/feed, POST /api/ev");
await window.fetch("/api/weather");
assert.equal(navigator.sendBeacon("/elsewhere"), true);
assert.deepEqual(sent, ["/api/weather", "/elsewhere"]);

const settings = (query) => {
  const s = liveSettings({ url: `${LIVE}/`, dir: "/d", as: "phone,desktop", engine: "webkit", query }, "pt-1");
  assert.deepEqual([s.E2E_BASE, s.E2E_PLAYERS, s.E2E_AS], [LIVE, "2", "phone,desktop"]);
  return s.E2E_QUERY;
};
assert.equal(settings(""), "room=pt-1&nostats=1&season=on&wx=on");
assert.equal(settings("&date=2026-12-31&room=mine"), "nostats=1&wx=on&date=2026-12-31&room=mine");
assert.throws(() => liveSettings({ url: "http://127.0.0.1:8787", dir: "/d", as: "phone", engine: "webkit" }, "pt-1"), /local build/);

const page = { clock: "12:00", shown: true, search: "", levi: undefined };
globalThis.document = {
  querySelector: (q) => (q === ".hud-clock" ? { textContent: page.clock } : { offsetParent: page.shown ? {} : null }),
};
globalThis.location = {
  get search() {
    return page.search;
  },
};
globalThis.window = {
  get __levi() {
    return page.levi;
  },
};
const live = (now) => {
  Object.assign(page, { clock: "12:00", shown: true, search: "", levi: undefined }, now);
  return hudLive();
};
assert.equal(live({}), true, "a page without debug is in the game once its HUD shows");
assert.equal(live({ shown: false }), false);
assert.equal(live({ clock: "" }), false);
assert.equal(live({ search: "?debug" }), false, "a page with debug waits for its player");
assert.equal(live({ search: "?debug", levi: { state: { player: {} } } }), true);
const inline = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const playwright = JSON.stringify(import.meta.resolve("playwright"));
const fakeBrowsers = inline(`import { chromium, firefox, webkit } from ${playwright};
for (const type of [chromium, firefox, webkit]) type.launch = async () => ({
  async newContext() {
    const page = { addInitScript() {}, setDefaultTimeout() {}, goto() {} };
    return {
      async exposeBinding(name, call) { page.hold = call; },
      async addInitScript() {},
      async route() { page.guarded = true; },
      newPage: async () => page,
    };
  },
  async newPage(options) { return (await this.newContext(options)).newPage(); },
});`);
const suitePages = (base) => {
  const test = `import { chromium, firefox, webkit } from ${playwright};
for (const type of [chromium, firefox, webkit]) {
  const browser = await type.launch();
  for (const page of [await browser.newPage(), await (await browser.newContext()).newPage()]) {
    console.log("guarded", !!page.guarded);
    page.hold?.(null, "PUT /api/save");
  }
}`;
  const preload = new URL("e2e/preload.mjs", import.meta.url).href;
  const run = spawnSync(process.execPath, ["--import", fakeBrowsers, "--import", preload, "--input-type=module", "-e", test], {
    encoding: "utf8",
    env: { ...process.env, E2E_ROOM: "a", E2E_BASE: base },
  });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout
    .replace(/^\[[\d.]+s\] /gm, "")
    .trim()
    .split("\n");
};
assert.deepEqual(
  suitePages(LIVE),
  [...Array(6).fill("guarded true"), ...Array(3).fill("NOT SENT to the live game: PUT /api/save")],
  "every page of a suite run against a game others play is guarded, and the log says what was held back",
);
assert.deepEqual(suitePages("http://127.0.0.1:8787"), Array(6).fill("guarded false"), "a run against a local Worker is unchanged");
console.log("ok");
