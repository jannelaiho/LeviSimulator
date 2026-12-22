import { readdirSync, readFileSync } from "node:fs";
import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/events/schedule.ts"; export * from "./src/events/kinds/registry.ts"; export * from "./src/events/kinds/hashes.ts";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const dir = `${ROOT}src/events/kinds/`;
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".ts") && !["registry.ts", "index.ts", "hashes.ts"].includes(f))
  .map((f) => f.slice(0, -3));
const index = readFileSync(`${dir}index.ts`, "utf8");
const defs = M.registeredKinds();

ok(
  files.every((f) => index.includes(`import "./${f}";`)),
  "every file in events/kinds is imported by kinds/index.ts",
);
ok(files.length === defs.length && files.every((f) => M.kindDef(f)), "each kinds file registers the kind named after it");
const hashes = Object.values(M.KIND_HASHES);
ok(new Set(hashes).size === hashes.length, "hash indices are unique");
ok(
  Object.keys(M.KIND_HASHES).sort().join() ===
    defs
      .map((d) => d.kind)
      .sort()
      .join(),
  "every registered kind has its number in hashes.ts, and no other name is there",
);
ok(
  hashes.every((h) => h >= 19),
  "hash indices do not reuse the core kinds' slots",
);
ok(
  defs.every((d, i) => i === 0 || M.KIND_HASHES[d.kind] > M.KIND_HASHES[defs[i - 1].kind]),
  "plans run in hash order",
);
ok(!M.isDestination("storm") && !M.isDestination("moose") && M.isDestination("husky"), "destination flags come from the kind files");
ok(!M.inTodayList("wedding") && M.inTodayList("husky") && M.inTodayList("derby"), "Today list flags come from the kind files");

process.exit(bad ? 1 : 0);
