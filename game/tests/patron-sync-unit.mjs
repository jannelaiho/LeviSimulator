// Bar and restaurant patrons must come and go on the shared world hour, not on a camera or a local timer: the delay each
// one waits is a pure function of the layout seed and their index, so every client in the venue agrees.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export { lateHour } from "./src/interiors/arrival.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
try {
  const { lateHour } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
  const first = lateHour(7, 3, 21);
  ok(first === lateHour(7, 3, 21), "same seed, index and hour give the same hour on every call");
  let inRange = true;
  const delays = new Set();
  for (let i = 0; i < 40; i++) {
    const d = 21 - lateHour(7, i, 21);
    if (d < 0 || d > 0.3) inRange = false;
    delays.add(d.toFixed(4));
  }
  ok(inRange, "delay stays within 0.3 game hours");
  ok(delays.size > 30, "patrons get different delays, so a crowd change is spread out");
  ok(lateHour(7, 3, 21) !== lateHour(8, 3, 21), "another venue gets its own delays");
} catch (e) {
  ok(false, "bundle and run: " + e.message);
}
process.exit(bad ? 1 : 0);
