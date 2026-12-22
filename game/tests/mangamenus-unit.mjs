import fs from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/art/manga/menus.ts"; export * from "./src/art/manga/map.ts"; export * from "./src/maps/mapPaint.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { printMenus, inkMap, LOOK, setMapNight, PAL } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};

{
  const set = [];
  const root = { style: { setProperty: (k, v) => set.push(`${k}=${v}`) } };
  const stock = { paper: { x: 1, y: 0.5, z: 0 }, ink: { x: 0, y: 0, z: 0.2 } };
  printMenus(stock, root);
  ok(set.join() === "--mp=rgb(255 128 0),--mi=rgb(0 0 51)", `the menus take the page's paper and ink: ${set}`);
  printMenus(stock, root);
  ok(set.length === 2, "the page's style is left alone while the colours stay the same");
  stock.paper.x = 0.5;
  printMenus(stock, root);
  ok(set.length === 4, "a new paper reaches the menus");
}

{
  const ink = inkMap(LOOK);
  const colours = JSON.stringify([ink.day, ink.night, ink.places, ink.targets, ink.marks, Object.values(ink.runs).map((r) => r.color), ink.players]).match(
    /#[0-9a-f]{3,6}/g,
  );
  ok(
    colours.every((c) => c === "#000" || c === "#fff"),
    "the maps are drawn in black and white only",
  );
  const same = (a, b) => Object.keys(a).sort().join() === Object.keys(b).sort().join();
  ok(
    same(ink, LOOK) && same(ink.day, LOOK.day) && same(ink.places, LOOK.places) && same(ink.targets, LOOK.targets) && same(ink.runs, LOOK.runs),
    "every map colour has an ink one",
  );
  const looks = ["novice", "easy", "intermediate", "advanced"].map((d) => `${ink.runs[d].width}/${ink.runs[d].dash}`);
  ok(new Set(looks).size === 4, "the four grades of run can be told apart without colour");
}

setMapNight(true);
ok(PAL.night && PAL.snow === LOOK.night.snow, "today's map still has its night colours");
setMapNight(false);
ok(PAL.snow === LOOK.day.snow, "and its day colours");

{
  const css = fs.readFileSync("src/art/manga/ui.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const others = (css.match(/#[0-9a-f]{3,8}\b|rgba?\(/gi) ?? []).filter((c) => !["#d3cfc2", "#2b1a16", "#fff", "#000"].includes(c));
  ok(!others.length, `the menus use the page's paper and ink, not ${others}`);
  const rules = css.replace(/^@keyframes manga-[\s\S]*?^\}$/gm, "");
  ok(
    rules.trim().startsWith(':root[data-art="manga"] {') && rules.split("\n").filter((l) => l === "}").length === 1,
    "every rule is inside the style's own block",
  );
}

console.log(bad ? `${bad} manga menu checks failed` : "manga menu checks ok");
process.exit(bad ? 1 : 0);
