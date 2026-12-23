import { build } from "./helpers/build.mjs";

const out = await build({
  entryPoints: [new URL("../src/render/shadowCadence.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { ShadowCadence } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let failed = 0;
for (const hz of [30, 60, 120]) {
  const cadence = new ShadowCadence();
  let updates = 0;
  for (let i = 0; i < hz; i++) if (cadence.due(1 / hz)) updates++;
  const ok = updates === 30;
  console.log(`${ok ? "PASS" : "FAIL"} ${hz} Hz display produces 30 shadow updates in one second (${updates})`);
  if (!ok) failed++;
}
{
  const cadence = new ShadowCadence();
  let updates = 0;
  for (let i = 0; i < 60; i++) if (cadence.due(1 / 60, 1 / 20)) updates++;
  const ok = updates === 20;
  console.log(`${ok ? "PASS" : "FAIL"} idle interval produces 20 shadow updates in one second (${updates})`);
  if (!ok) failed++;
}
console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);
