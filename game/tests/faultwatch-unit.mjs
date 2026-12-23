import { readFileSync } from "node:fs";
import vm from "node:vm";
import { FaultWatch, NO_ROOM_MS } from "../src/telemetry/faultWatch.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
  const said = [];
  let asked = 0;
  let lost = false;
  const gl = {
    LINK_STATUS: 1,
    isContextLost: () => lost,
    getProgramParameter: (p) => (asked++, p !== "broken"),
    getProgramInfoLog: () => "Fragment shader is not compiled.",
  };
  const watch = new FaultWatch((kind, msg) => said.push([kind, msg]));
  let ready = false;
  const programs = [1, 2, 3, 4, 5].map((id) => ({ id, name: `mat${id}`, program: id === 4 ? "broken" : "fine", isReady: () => id !== 5 || ready }));
  watch.shaders(gl, programs);
  ok(asked === 3 && said.length === 0, "a few shaders are asked at a time");
  watch.shaders(gl, programs);
  ok(asked === 4 && said.length === 1 && said[0][0] === "shader" && said[0][1].startsWith("mat4 did not build"), "a shader that was not built is told by name");
  ready = true;
  watch.shaders(gl, programs);
  watch.shaders(gl, programs);
  ok(asked === 5 && said.length === 1, "one still being built is asked later, and each only once");
  lost = true;
  watch.shaders(gl, [{ id: 9, name: "x", program: "broken" }]);
  ok(said.length === 1, "lost graphics are not taken for broken shaders");
}

{
  const said = [];
  const watch = new FaultWatch((kind) => said.push(kind));
  watch.room(true, "connecting", 5000);
  watch.room(true, "offline", 5000 + NO_ROOM_MS - 1);
  watch.room(true, "online", 5000 + NO_ROOM_MS);
  watch.room(true, "offline", 5000 + NO_ROOM_MS + 1);
  watch.room(false, "offline", 5000 + NO_ROOM_MS * 2);
  watch.room(true, "offline", 5000 + NO_ROOM_MS * 3);
  ok(said.length === 0, "a room found in time, a short break, a hidden page or a player alone by choice is no fault");
  watch.room(true, "offline", 5000 + NO_ROOM_MS * 4);
  watch.room(true, "offline", 5000 + NO_ROOM_MS * 9);
  ok(said.join() === "room", "a minute without a room is told once");
}

// the page's inline script: what stops the game's own scripts from starting
const inline = readFileSync(new URL("../index.html", import.meta.url), "utf8").match(/<script>([\s\S]*?)<\/script>/)[1];
function page({ host = "game.example", search = "", optOut = null, resources = [], opened = "navigate", files = "{a}", live = "<p>{a}" } = {}) {
  const sent = [];
  const nodes = {};
  const reloads = [];
  const node = (k) => (nodes[k] ??= { hidden: true, textContent: "", addEventListener() {} });
  let onError;
  class ErrorEvent {
    constructor(o) {
      Object.assign(this, o);
    }
  }
  const window = {};
  vm.runInNewContext(inline.replaceAll(/\bfirstLoadFailed\(/g, "window.firstLoadFailed("), {
    window,
    ErrorEvent,
    Blob: class {
      constructor(parts) {
        this.text = parts.join("");
      }
    },
    addEventListener: (_, fn) => (onError = fn),
    document: {
      getElementById: () => ({ querySelector: node }),
      querySelector: (q) => (q.startsWith("meta") ? { content: "v1.2.3" } : q.includes("importmap") ? files && { textContent: files } : node(q)),
    },
    location: { hostname: host, origin: `https://${host}`, search, reload: () => reloads.push(1) },
    localStorage: { getItem: () => optOut },
    fetch: async () => (live === null ? Promise.reject(new Error("offline")) : { ok: true, text: async () => live }),
    navigator: { sendBeacon: (url, blob) => sent.push([url, JSON.parse(blob.text).x[0]]) },
    performance: { getEntriesByType: (type) => (type === "navigation" ? [{ type: opened }] : resources) },
  });
  return { sent, nodes, reloads, window, fail: (o) => onError(o), broke: (o) => onError(new ErrorEvent({ target: {}, ...o })) };
}
const scriptFails = (p) => p.fail({ target: { tagName: "SCRIPT", src: "https://game.example/assets/index-Xy12Cd34.js" } });
const settled = () => new Promise((done) => setTimeout(done, 5));
{
  const p = page({ resources: [{ name: "https://game.example/assets/sim-Ab12Cd34.js", responseStatus: 404 }] });
  scriptFails(p);
  ok(
    p.sent.length === 1 && p.sent[0][0] === "/api/ev" && p.sent[0][1].m === "did not load: sim.js" && p.sent[0][1].b === "v1.2.3",
    "a script that did not load is reported by the file that was missing",
  );
  ok(p.nodes.button.hidden === false, "and the player gets the button to try again");
}
for (const [what, o, times] of [
  ["whose files a release took away while it loaded opens itself again", { live: "<p>{b}" }, 1],
  ["that was opened again already does not reload for ever", { live: "<p>{b}", opened: "reload" }, 0],
  ["that is still the one on the server is left alone", {}, 0],
  ["without a network is left alone", { live: null }, 0],
  ["that names no files, as on a dev server, is left alone", { files: null, live: "<p>{b}" }, 0],
]) {
  const first = page(o);
  scriptFails(first);
  const later = page(o);
  later.window.firstLoadFailed();
  await settled();
  ok(first.reloads.length === times && later.reloads.length === times, `a page ${what}`);
}
{
  const p = page({ live: "<p>{b}" });
  p.window.firstLoadFailed("This browser could not start the graphics.");
  await settled();
  ok(!p.reloads.length, "a fault that no new release mends does not open the page again");
}
{
  const p = page();
  p.broke({ message: "SyntaxError: x", filename: "https://game.example/assets/sim-Ab12Cd34.js", lineno: 1, colno: 9 });
  ok(
    p.sent[0][1].p === "sim-Ab12Cd34.js:1:9" && p.nodes.button.hidden === false,
    "a script the browser cannot read is reported with its place, and the player is told",
  );
}
{
  const p = page();
  p.fail({ target: { tagName: "SCRIPT", src: "https://wallet.example/inject.js" } });
  p.window.faultsWatched = true;
  p.fail({ target: { tagName: "SCRIPT", src: "https://game.example/assets/index-Xy12Cd34.js" } });
  ok(p.sent.length === 0 && !p.nodes.p, "nor is a script that an extension put in the page, or one refused in the middle of a game");
}
{
  const p = page();
  p.broke({ message: "x", filename: "chrome-extension://abc/x.js", lineno: 1, colno: 9 });
  p.window.faultsWatched = true;
  p.broke({ message: "x", filename: "https://game.example/assets/sim-Ab12Cd34.js", lineno: 1, colno: 9 });
  ok(p.sent.length === 0 && !p.nodes.p, "an extension's error, or one after the game started, is not taken for a game that never started");
}
for (const [why, o] of [
  ["on this computer", { host: "localhost" }],
  ["in a debug session", { search: "?debug" }],
  ["for a player who opted out", { optOut: "1" }],
  ["when asked in the address not to", { search: "?nostats=1" }],
]) {
  const p = page(o);
  p.fail({ target: { tagName: "SCRIPT", src: `https://${o.host ?? "game.example"}/assets/index-Xy12Cd34.js` } });
  ok(p.sent.length === 0 && p.nodes.button.hidden === false, `nothing is sent ${why}, but the player is still told`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
