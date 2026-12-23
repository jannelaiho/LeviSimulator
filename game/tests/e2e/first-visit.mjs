// What a first visit downloads from a build: MB and files before the title and before the game, and the largest files.
//   npx vite build --bypass-lock --outDir /tmp/build && node tests/e2e/first-visit.mjs /tmp/build [--mbit 10] [--tier high|medium|low] [--style painted] [--top 10]
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { chromium } from "playwright";
import { enterGame, GPU_ARGS, hudLive, neutralQuery, suppressDraws, waitTitle } from "./lib.mjs";

const args = process.argv.slice(2);
const dist = args[0] && !args[0].startsWith("--") ? path.resolve(args[0]) : "";
if (!dist || !fs.existsSync(path.join(dist, "index.html"))) {
  console.error("usage: node tests/e2e/first-visit.mjs <build folder> [--mbit 10] [--tier high|medium|low] [--style painted] [--top 10]");
  process.exit(2);
}
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const mbit = Number(opt("mbit", 10));
const top = Number(opt("top", 10));

// Cloudflare packs only the types on its own fixed list. These are the ones the game has; public/_headers puts /assets/*.bin on it.
const PACKED = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
};
const packedType = (file) => PACKED[path.extname(file)] ?? (/[\\/]assets[\\/][^\\/]+\.bin$/.test(file) ? "application/x-protobuf" : null);
const PLAIN = { ".webp": "image/webp", ".jpg": "image/jpeg", ".png": "image/png", ".woff2": "font/woff2" };

const packed = new Map();
function pack(file) {
  if (!packed.has(file)) {
    const bytes = fs.readFileSync(file);
    const quality = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } };
    packed.set(file, packedType(file) ? zlib.brotliCompressSync(bytes, quality) : bytes);
  }
  return packed.get(file);
}
// packed before the page asks, so that packing takes no time from the visit
for (const f of fs.readdirSync(path.join(dist, "assets"))) if (!f.endsWith(".map")) pack(path.join(dist, "assets", f));

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, "http://x");
  if (pathname.startsWith("/api")) return res.writeHead(503).end();
  let file = path.join(dist, decodeURIComponent(pathname));
  if (!file.startsWith(dist) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    if (path.extname(pathname)) return res.writeHead(404).end();
    file = path.join(dist, "index.html");
  }
  const type = packedType(file);
  const body = pack(file);
  // Cloudflare lets the browser keep a file outside /assets only if it asks again: a second look at it costs an empty answer
  const kept = pathname.startsWith("/assets/")
    ? { "cache-control": "public, max-age=31536000, immutable" }
    : { "cache-control": "public, max-age=0, must-revalidate", etag: `"${body.length}"` };
  if (kept.etag && req.headers["if-none-match"] === kept.etag) return res.writeHead(304, kept).end();
  res.writeHead(200, {
    "content-type": type ?? PLAIN[path.extname(file)] ?? "application/octet-stream",
    "content-length": body.length,
    ...kept,
    ...(type ? { "content-encoding": "br" } : {}),
  });
  res.end(body);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));

const browser = await chromium.launch({ args: GPU_ARGS, channel: "chromium" });
try {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript(
    ([tier, style]) => {
      localStorage.setItem("levisim.gfx", tier);
      localStorage.setItem("levisim.gfx.style", style);
      localStorage.setItem("levi.airport.played", "1");
      performance.setResourceTimingBufferSize(5000);
      // read in the page: a question from outside waits behind the drawing, and sees the title seconds late on software WebGL
      const seen = new MutationObserver(() => {
        if (!document.querySelector(".title.show")) return;
        window.__titleAt = performance.now();
        seen.disconnect();
      });
      seen.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
    },
    [opt("tier", "high"), opt("style", "painted")],
  );
  const page = await ctx.newPage();
  page.setDefaultTimeout(200000);
  await suppressDraws(page);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 50, downloadThroughput: mbit * 125000, uploadThroughput: mbit * 30000 });
  await page.goto(`http://127.0.0.1:${server.address().port}/?debug&noairport${neutralQuery("")}`);
  await waitTitle(page);
  await page.evaluate(`{
    const hudLive = ${hudLive};
    const look = () => (hudLive() ? (window.__gameAt = performance.now()) : requestAnimationFrame(look));
    requestAnimationFrame(look);
  }`);
  await enterGame(page);
  await page.waitForFunction(() => window.__gameAt);
  const { titleAt, gameAt, files } = await page.evaluate(() => ({
    titleAt: window.__titleAt,
    gameAt: window.__gameAt,
    files: [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")]
      .filter((e) => e.transferSize > 0)
      .map((e) => ({ name: new URL(e.name).pathname, bytes: e.transferSize, end: e.responseEnd })),
  }));
  const before = (at) => {
    const list = files.filter((f) => f.end <= at);
    return { seconds: +(at / 1000).toFixed(1), mb: +(list.reduce((n, f) => n + f.bytes, 0) / 1e6).toFixed(2), files: list.length };
  };
  console.log(JSON.stringify({ mbit, title: before(titleAt), game: before(gameAt) }));
  for (const f of files.sort((a, b) => b.bytes - a.bytes).slice(0, top))
    console.log(`${String(Math.round(f.bytes / 1000)).padStart(6)} kB ${f.end <= titleAt ? "before the title" : "after the title "} ${f.name}`);
} finally {
  await browser.close();
  server.close();
}
