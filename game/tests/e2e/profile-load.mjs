// CPU profile of a page load, from navigation to the first full picture behind the title. Needs an unminified build: tools/profile-load.sh builds one and runs this.
// node tests/e2e/profile-load.mjs <dist dir> [--tier high|medium|low] [--root loadWorld] [--top 25] [--out profile.cpuprofile]
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
import { GPU_ARGS, neutralQuery, waitTitle } from "./lib.mjs";

const a = process.argv.slice(2);
const dist = a[0] && !a[0].startsWith("--") ? path.resolve(a[0]) : "";
if (!dist) {
  console.error("usage: node tests/e2e/profile-load.mjs <dist dir> [--tier t] [--root fn] [--top n] [--out file]");
  process.exit(2);
}
const opt = (k, d) => (a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d);
const tier = opt("tier", "high");
const root = opt("root", "loadWorld");
const top = Number(opt("top", 25));
const out = opt("out", "");

const FULL_PICTURE_DRAWS = 150;
// The title element exists long before or after the first picture, depending on how the main thread was split.
function timeFirstPicture(least) {
  let draws = 0;
  let gl = null;
  const read = () => {
    const bound = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    // reading a pixel waits until the picture is really drawn
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, bound);
    window.__firstPicture = { ms: performance.now(), draws };
  };
  let done = false;
  const proto = WebGL2RenderingContext.prototype;
  for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"]) {
    const real = proto[name];
    proto[name] = function (...args) {
      gl = this;
      // a microtask runs as soon as the drawing task ends, before other main-thread work can be counted in
      if (++draws === least && !done) {
        done = true;
        queueMicrotask(read);
      }
      return real.apply(this, args);
    };
  }
  const frame = () => {
    if (done) return;
    draws = 0;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
};
const server = http.createServer((req, res) => {
  const file = path.join(dist, decodeURIComponent(new URL(req.url, "http://x").pathname));
  const target = file.startsWith(dist + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(dist, "index.html");
  res.writeHead(200, { "content-type": TYPES[path.extname(target)] ?? "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ args: GPU_ARGS, channel: "chromium" });
let profile;
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript((t) => localStorage.setItem("levisim.gfx", t), tier);
  await ctx.addInitScript(timeFirstPicture, FULL_PICTURE_DRAWS);
  const page = await ctx.newPage();
  page.setDefaultTimeout(180000);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
  await cdp.send("Profiler.start");
  const t0 = Date.now();
  await page.goto(`${base}/?debug${neutralQuery("")}`);
  await waitTitle(page);
  console.log(`title element after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  try {
    const picture = await page.waitForFunction(() => window.__firstPicture).then((h) => h.jsonValue());
    console.log(`first full picture after ${(picture.ms / 1000).toFixed(1)} s (${picture.draws} draws)`);
  } catch (e) {
    if (e.name !== "TimeoutError") throw e;
    console.log(`no frame reached ${FULL_PICTURE_DRAWS} draws, so no first full picture was timed`);
    process.exitCode = 1;
  }
  profile = (await cdp.send("Profiler.stop")).profile;
} finally {
  await browser.close();
  server.close();
}
if (out) fs.writeFileSync(out, JSON.stringify(profile));

const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
const parent = new Map();
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const name = (id) => nodes.get(id).callFrame.functionName || "(anonymous)";
const where = (id) => {
  const f = nodes.get(id).callFrame;
  return `${name(id)} ${f.url.split("/").pop()}:${f.lineNumber + 1}`;
};
const per = (profile.endTime - profile.startTime) / 1000 / profile.samples.length;
const rows = (m, n) =>
  [...m]
    .filter(([k]) => !k.startsWith("(root)"))
    .sort((x, y) => y[1] - x[1])
    .slice(0, n)
    .map(([k, ms]) => `${ms.toFixed(0).padStart(7)} ms  ${k}`);

const self = new Map();
const inclusive = new Map();
const rootSelf = new Map();
const rootInclusive = new Map();
let rootTotal = 0;
for (const id of profile.samples) {
  const key = where(id);
  self.set(key, (self.get(key) ?? 0) + per);
  const seen = new Set();
  let underRoot = false;
  for (let n = id; n !== undefined; n = parent.get(n)) {
    const k = where(n);
    if (!seen.has(k)) {
      seen.add(k);
      inclusive.set(k, (inclusive.get(k) ?? 0) + per);
    }
    if (name(n) === root) underRoot = true;
  }
  if (!underRoot) continue;
  rootTotal += per;
  rootSelf.set(key, (rootSelf.get(key) ?? 0) + per);
  for (const k of seen) if (!k.startsWith(`${root} `)) rootInclusive.set(k, (rootInclusive.get(k) ?? 0) + per);
}
const wall = (profile.endTime - profile.startTime) / 1000;
console.log(`profile ${wall.toFixed(0)} ms\n`);
if (rootTotal) {
  console.log(
    `under ${root}: ${rootTotal.toFixed(0)} ms in total\ninclusive (with callees):\n${rows(rootInclusive, top).join("\n")}\n\nself:\n${rows(rootSelf, top).join("\n")}\n`,
  );
} else console.log(`no samples under ${root}: is the build minified?\n`);
console.log(`whole load, inclusive:\n${rows(inclusive, top).join("\n")}\n\nwhole load, self:\n${rows(self, top).join("\n")}`);
