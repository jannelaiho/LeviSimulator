import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/boot/frameSeconds.ts"; export { formation, SHAPES } from "./src/droneShow/rules.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

ok(Math.abs(M.frameSeconds(1016, 1000) - 0.016) < 1e-9, "an ordinary frame takes the time since the last one");
ok(M.frameSeconds(5000, 1000) === 0.1, "a frame after a long stop counts as a tenth of a second");
ok(M.frameSeconds(1000, 4400) === 0, "a first frame that the browser began before the loop started takes no time");
const shape = M.formation(M.frameSeconds(1000, 4400), 0, 40, [0, 0]);
ok(shape >= 0 && shape < M.SHAPES, `a drone show that is on at the first frame has a shape to fly (${shape})`);

process.exit(bad ? 1 : 0);
