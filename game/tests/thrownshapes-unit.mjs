import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: [
      `export { weaponModel } from "./src/player/weaponView.ts";`,
      `export { thrownModel } from "./src/player/throwProps.ts";`,
      `export { disposeLootGeometries } from "./src/loot/models.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const { weaponModel, thrownModel, disposeLootGeometries } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const shapes = (root) => {
  const list = [];
  root.traverse((o) => o.geometry && list.push(o.geometry));
  return list;
};
const same = (a, b) => a.length > 0 && a.length === b.length && a.every((g, i) => g === b[i]);

for (const id of ["bottle", "chair", "rifle", "pan", "snowball"])
  ok(same(shapes(weaponModel(id).obj), shapes(weaponModel(id).obj)), `two ${id}s share their shapes`);
for (const id of ["glass", "can", "shovel"]) ok(same(shapes(thrownModel(id).obj), shapes(thrownModel(id).obj)), `two thrown ${id} things share their shapes`);

const first = weaponModel("ski");
first.rest = "flat";
first.obj.position.set(1, 2, 3);
const second = weaponModel("ski");
ok(second.rest === "lean" && second.obj.position.length() === 0 && second.obj !== first.obj, "placing one thing does not move the next");

let freed = 0;
const pan = weaponModel("pan").obj;
for (const g of shapes(pan)) g.addEventListener("dispose", () => freed++);
disposeLootGeometries(pan);
ok(freed === 0, "clearing a found thing does not free the shapes it shares");

process.exit(bad ? 1 : 0);
