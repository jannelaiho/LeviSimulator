import { build } from "./helpers/build.mjs";
import { WEATHER } from "./e2e/look-weather.mjs";

globalThis.localStorage = { getItem: () => null, setItem: () => {} };

const out = await build({
  entryPoints: [new URL("../src/render/weather.ts", import.meta.url).pathname],
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env.DEV": "false" },
});
const { weatherAt } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
for (const [name, want] of Object.entries(WEATHER)) {
  // a storm and a whiteout are forced on top of the schedule, so the game has no such moment of its own
  if (want.blizzard || want.forced) continue;
  const real = weatherAt(want.at);
  const same = Math.abs(real.snow - want.snow) < 0.01 && Math.abs(real.cloud - want.cloud) < 0.01;
  console.log(`${same ? "PASS" : "FAIL"} look.mjs --weather ${name} is what the game has then (snow ${real.snow.toFixed(2)}, cloud ${real.cloud.toFixed(2)})`);
  if (!same) bad++;
}
process.exit(bad ? 1 : 0);
