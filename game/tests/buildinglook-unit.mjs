import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/world/buildingLook.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const ids = Array.from({ length: 300 }, (_, i) => `way${1000 + i}`);
const walls = new Set(ids.map((id) => m.wallColorFor(id, "house")));
check(walls.size >= 8, "houses get many different wall colours");
check(
  ids.every((id) => m.wallColorFor(id, "house") === m.wallColorFor(`${id}`, "house")),
  "a building keeps its wall colour",
);
check(
  ids.every((id) => m.roofColorFor(id, "house") === m.roofColorFor(`${id}`, "house")),
  "a building keeps its roof colour",
);
check(new Set(ids.map((id) => m.roofColorFor(id, "house"))).size >= 6, "roofs vary in colour");
check(m.wallColorFor("a", "industrial") === undefined && m.roofColorFor("a", "industrial") === undefined, "industrial buildings keep their data colours");
const hipped = ids.filter((id) => m.roofShapeFor(id, "house", "gabled", 80) === "hipped").length;
check(hipped > 20 && hipped < 100, "a minority of small gabled houses get hipped roofs");
check(
  ids.every((id) => m.roofShapeFor(id, "house", "gabled", 500) === "gabled"),
  "large buildings stay gabled",
);
check(
  ids.every((id) => m.roofShapeFor(id, "house", "flat", 80) === "flat"),
  "flat and skillion roofs are kept",
);

if (failures) {
  console.log(`${failures} building look check(s) failed`);
  process.exit(1);
}
