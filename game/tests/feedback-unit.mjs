// Node unit checks for the feedback intake (worker/stats.ts parseFeedback): only a 1..5 rating makes feedback, the
// text is cleaned and capped, and nothing but rating, text, build and time is kept.
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "levi-fb-"));
const outfile = join(dir, "bundle.mjs");
await build({
  entryPoints: [new URL("../worker/stats.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  loader: { ".html": "text" },
  logLevel: "silent",
});
const { parseFeedback } = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
ok(parseFeedback(null, 1) === null && parseFeedback({}, 1) === null, "no rating, no feedback");
ok(parseFeedback({ r: 0 }, 1) === null && parseFeedback({ r: 6 }, 1) === null && parseFeedback({ r: "x" }, 1) === null, "ratings outside 1..5 are refused");
const f = parseFeedback({ r: 4, t: "  fun\n\ttimes\u0007  ", v: "abc123", name: "Bob", ip: "1.2.3.4" }, 99);
ok(f && f.r === 4 && f.x === "fun times" && f.v === "abc123" && f.t === 99, "text is cleaned and the fields are the four kept");
ok(Object.keys(f).sort().join() === "r,t,v,x", "nothing else is carried (no name, address or id)");
ok(parseFeedback({ r: 3, t: "x".repeat(5000) }, 1).x.length === 400, "text is capped at 400 characters");
ok(parseFeedback({ r: 3, v: "<script>" }, 1).v === "unknown", "a odd build id becomes unknown");
ok(parseFeedback({ r: 5 }, 1).x === "", "text is optional");
process.exit(bad ? 1 : 0);
