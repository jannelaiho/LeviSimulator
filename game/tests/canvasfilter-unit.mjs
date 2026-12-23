import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/canvasFilter.ts"; export { photoFile } from "./src/player/photoFile.ts"; export { reseedableRng, rng } from "./src/world/util.ts"; export { softEdges } from "./src/world/softEdges.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { blurGrey, canvasFilters, colourMatrices, filterPixels, photoFile, reseedableRng, rng, softEdges } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const pixel = (rgb, css) => {
  const px = Uint8ClampedArray.from([...rgb, 255]);
  filterPixels(px, css);
  return [...px];
};
const near = (a, b, by = 1) => a.every((v, i) => Math.abs(v - b[i]) <= by);

ok(canvasFilters === false, "a browser without canvas filters is recognised");
ok(near(pixel([200, 60, 20], "none"), [200, 60, 20, 255], 0), "no filter keeps the picture");
const grey = pixel([200, 60, 20], "grayscale(1)");
ok(grey[0] === grey[1] && grey[1] === grey[2] && Math.abs(grey[0] - 87) <= 1, `the black-and-white photo has no colour left (${grey})`);
ok(near(pixel([100, 100, 100], "brightness(1.5)"), [150, 150, 150, 255]), "brightness multiplies");
ok(near(pixel([127, 200, 55], "contrast(2)"), [127, 255, 0, 255]), "contrast spreads from the middle and stops at the ends");
ok(near(pixel([90, 90, 90], "saturate(1.45) hue-rotate(-12deg)"), [90, 90, 90, 255]), "grey stays grey under saturation and hue");
ok(near(pixel([255, 0, 0], "hue-rotate(120deg)"), [0, 113, 0, 255], 2), "red turned by 120 degrees is green");
ok(near(pixel([255, 255, 255], "sepia(1)"), [255, 255, 239, 255]), "sepia turns white to cream");
let refused = false;
try {
  colourMatrices("invert(1)");
} catch {
  refused = true;
}
ok(refused, "a filter without a fallback is refused, not skipped");

const W = 41;
const dot = new Float32Array(W * W);
dot[20 * W + 20] = 1000;
blurGrey(dot, W, W, 3);
const total = dot.reduce((a, b) => a + b, 0);
ok(Math.abs(total - 1000) < 1, `the blur keeps the amount of light (${total.toFixed(2)})`);
ok(Math.abs(dot[20 * W + 20] - 1000 / (2 * Math.PI * 9)) < 2, `and is as wide as CSS blur(3px) (peak ${dot[20 * W + 20].toFixed(1)}, a Gaussian has 17.7)`);
ok(Math.abs(dot[20 * W + 17] - dot[17 * W + 20]) < 1e-3 && Math.abs(dot[20 * W + 17] - dot[20 * W + 23]) < 1e-3, "the same in every direction");

const RES = 64;
const mask = new Uint8ClampedArray(RES * RES * 4);
for (let z = 0; z < RES; z++) for (let x = RES / 2; x < RES; x++) mask[(z * RES + x) * 4] = 255;
const soft = softEdges(mask, RES);
ok(soft(4, 32) < 0.01 && soft(60, 32) > 0.99, "far from an edge the mask is unchanged");
ok(Math.abs(soft(32, 32) - 0.5) < 0.02, "half way at the edge");
ok(soft(27, 32) > 0.08 && soft(27, 32) < 0.3, `and fades over about 5 pixels (${soft(27, 32).toFixed(2)})`);

const dice = reseedableRng();
dice.seed(1234);
const plain = rng(1234);
const first = [dice.next(), dice.next()];
ok(first[0] === plain() && first[1] === plain(), "the reseedable dice roll like rng()");
dice.seed(1234);
ok(dice.next() === first[0], "and start over when seeded again");

const file = photoFile("data:image/png;base64," + Buffer.from([137, 80, 78, 71]).toString("base64"));
ok(file.type === "image/png" && file.size === 4 && /^greetings-from-levi-\d+\.png$/.test(file.name), "a photo becomes a picture file to share");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
