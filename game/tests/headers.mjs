// (rc) HTTP checks for the static-asset setup (wrangler.jsonc assets + public/_headers + worker/index.ts), no browser:
//   node tests/headers.mjs [BASE]       BASE default http://127.0.0.1:8787 (a `wrangler dev` of a fresh build)
// Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
const BASE = (process.argv[2] || process.env.E2E_BASE || "http://127.0.0.1:8787").replace(/\/$/, "");
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const get = (path, mode = "no-cors") => fetch(BASE + path, { redirect: "manual", headers: { "sec-fetch-mode": mode } });

const index = await (await get("/", "navigate")).text();
const chunk = index.match(/\/assets\/[^"']+\.js/)?.[0];
ok(!!chunk, `index.html references a build chunk (${chunk})`);
if (chunk) {
  const r = await get(chunk);
  ok(r.status === 200 && /immutable/.test(r.headers.get("cache-control") || ""), `${chunk}: 200, immutable (${r.status}, ${r.headers.get("cache-control")})`);
}
for (const mode of ["no-cors", "navigate"]) {
  const r = await get("/assets/no-such-chunk-0000.js", mode);
  const cc = r.headers.get("cache-control") || "";
  ok(r.status === 404, `missing /assets file (${mode}) is a 404, not index.html (${r.status} ${r.headers.get("content-type")})`);
  ok(!/immutable|max-age=[1-9]/.test(cc), `missing /assets file (${mode}) is not cached (${cc || "no cache-control"})`);
}
{
  const r = await get("/?room=x", "navigate");
  ok(r.status === 200 && /text\/html/.test(r.headers.get("content-type") || ""), `/?room=x serves the game (${r.status})`);
  ok(!/immutable/.test(r.headers.get("cache-control") || ""), `index.html is not immutable (${r.headers.get("cache-control")})`);
}
{
  const r = await get("/manifest.webmanifest");
  ok(r.status === 200 && /manifest\+json/.test(r.headers.get("content-type") || ""), `manifest: ${r.status} ${r.headers.get("content-type")}`);
  ok(/max-age=3600/.test(r.headers.get("cache-control") || ""), `manifest cached 1 h (${r.headers.get("cache-control")})`);
}
{
  const r = await get("/icons/icon-192.png");
  ok(r.status === 200 && /max-age=86400/.test(r.headers.get("cache-control") || ""), `icon: ${r.status}, ${r.headers.get("cache-control")}`);
}
{
  const r = await get("/api/health");
  ok(r.status === 200 && (await r.text()) === "ok", "/api/health ok");
  const n = await get("/api/nope");
  ok(n.status === 404, `/api/nope 404 (${n.status})`);
}
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
