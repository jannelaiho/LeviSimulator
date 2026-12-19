import { build } from "esbuild";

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
  ["small prop beyond reach is dropped", 50 * 50, 2, true],
  ["small prop within reach stays", 30 * 30, 2, false],
  ["building beyond reach stays", 60 * 60, 20, false],
  ["small prop at the edge stays", 40 * 40, 2, false],
];
let failed = 0;
for (const [name, d2, r, want] of cases) {
  const ok = dropsFromShadowPass(d2, r) === want;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
