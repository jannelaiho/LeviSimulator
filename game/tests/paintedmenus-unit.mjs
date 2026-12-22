import fs from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/art/painted/map.ts"; export * from "./src/maps/mapPaint.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { paintedMap, LOOK } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (cond, msg) => {
  if (cond) return;
  bad++;
  console.log("FAIL", msg);
};
const light = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [light(a), light(b)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
};

const css = fs.readFileSync("src/art/painted/ui.css", "utf8");
const colour = (name) => css.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1] ?? ok(false, `the sheet sets --${name}`);
const reads = (text, plate, on) => {
  const c = contrast(text, plate);
  ok(c >= 4.5, `${text} on ${on} ${plate} has contrast ${c.toFixed(1)}, under 4.5`);
};

for (const file of ["stroke.svg", "sheet.svg", "title.svg"]) {
  const paints = new Set(fs.readFileSync(`src/art/painted/${file}`, "utf8").match(/#[0-9a-f]{6}/g));
  ok(paints.size === 3, `${file} is painted in three tones`);
  for (const paint of paints) for (const text of ["snow", "muted", "birch", "good", "bad", "info", "drunk"]) reads(colour(text), paint, file);
}
for (const face of ["face", "face-lit", "mitten"]) reads(colour("snow"), colour(face), "a button");
ok(contrast(colour("mitten"), colour("birch")) >= 3, "the hold-to-confirm ring stands out on the birch button");
const rule = (selector) => css.slice(css.indexOf(`\n  ${selector} {`)).split("}")[0];
ok(rule('.wc-list button[aria-current="true"] :is(small, em, .wc-eyes)').includes("var(--ink)"), "the chosen camera's small print is dark on birch");
reads(colour("ink"), colour("birch"), "the main button");
reads(colour("ink"), colour("snow-shade"), "the phone");

const map = paintedMap(LOOK);
const keys = (o) => Object.keys(o).sort().join();
ok(keys(map) === keys(LOOK) && ["day", "night", "runs"].every((k) => keys(map[k]) === keys(LOOK[k])), "the painted map names only colours the map has");
for (const time of ["day", "night"]) {
  for (const word of ["text", "street", "liftText", "area"]) reads(map[time][word], map[time].snow, `the ${time} map's snow`);
  ok(contrast(map[time].road, map[time].roadCase) > 2, `roads have an edge on the ${time} map`);
}
const runs = ["novice", "easy", "intermediate", "advanced"].map((d) => map.runs[d]);
ok(
  new Set(runs.map((r) => r.color)).size === 4 && runs.every((r) => r.swatch === r.color),
  "the four grades of run have their own colours, the same in the key",
);

console.log(bad ? `${bad} painted menu checks failed` : "painted menus ok");
process.exit(bad ? 1 : 0);
