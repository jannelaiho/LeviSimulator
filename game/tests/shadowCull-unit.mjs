import { build } from "./helpers/build.mjs";

const out = await build({
  entryPoints: [new URL("../src/render/shadowCull.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { dropsFromShadowPass } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

const cases = [
  ["casting small prop beyond reach is dropped", 50 * 50, 2, true, true],
  ["small prop within reach stays", 30 * 30, 2, false, true],
  ["building beyond reach stays", 60 * 60, 20, false, true],
  ["casting small prop inside hysteresis stays", 43 * 43, 2, false, true],
  ["dropped small prop inside hysteresis stays dropped", 43 * 43, 2, true, false],
];
let failed = 0;
for (const [name, d2, r, want, casting] of cases) {
  const ok = dropsFromShadowPass(d2, r, casting) === want;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
