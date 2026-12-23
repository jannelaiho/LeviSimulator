import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/ui/shown.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { insetOf } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};

ok(
  insetOf({ left: 800, top: 300, right: 950, bottom: 450 }, 1000, 500) === "60.00% 5.00% 10.00% 80.00%",
  "the map opens from the small map's place: top, right, bottom, left",
);
ok(
  insetOf({ left: -20, top: -10, right: 1200, bottom: 600 }, 1000, 500) === "0.00% 0.00% 0.00% 0.00%",
  "a small map past the edge never clips outside the screen",
);

process.exit(failed ? 1 : 0);
