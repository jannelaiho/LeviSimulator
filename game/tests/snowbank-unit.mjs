// Node unit checks for the pure rules behind the banks feature (src/sim/snowBank.ts: how far boots sink into a
// ploughed bank, how much of it holds you, how wading slows you). The feature file only wires it to the scene.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { bankSink, bankSupport, skiBankSupport, wadeMul } from "./src/sim/snowBank.ts";`,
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
const { bankSink, bankSupport, skiBankSupport, wadeMul } = M;

let fails = 0;
const ok = (c, msg) => {
  if (!c) {
    fails++;
    console.log("FAIL", msg);
  }
};

// no bank, no sinking and nothing to stand on
ok(bankSink(0) === 0 && bankSupport(0) === 0 && skiBankSupport(0) === 0, "flat ground has no bank");
ok(bankSink(0.01) === 0, "a film of snow is ignored");
for (const h of [0.05, 0.2, 0.5, 1, 2, 3]) {
  ok(Math.abs(bankSink(h) + bankSupport(h) - h) < 1e-9, `sink + support is the bank height at ${h}`);
  ok(bankSink(h) > 0 && bankSink(h) < h, `boots sink only part of the way at ${h}`);
  ok(skiBankSupport(h) > bankSupport(h), `skis spread the load, so they ride higher than boots at ${h}`);
}
ok(bankSupport(2) > bankSupport(1), "a taller bank holds you higher");
ok(wadeMul(0) === 1, "no sinking, no slowing");
ok(wadeMul(0.3) < 1 && wadeMul(0.6) < wadeMul(0.3), "deeper wading is slower");

if (fails) {
  console.log(`snowbank-unit: ${fails} failed`);
  process.exit(1);
}
console.log("snowbank-unit: ok");
