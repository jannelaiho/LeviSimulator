// Focused checks for the seasonal rocket inventory view and its use of SimState.seasonRockets.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/season/rockets.ts";`,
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
const { rocketActionLabel, rocketCount, rocketWheelSlots } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const state = () => ({ player: { mode: "walk", speed: 0, grounded: true }, interior: null, seasonRockets: 0 });

const empty = state();
ok(rocketCount(empty) === 0 && rocketWheelSlots(empty, () => {}, true).length === 0, "no inventory slot without rockets");

const own = state();
own.seasonRockets = 3;
let ran = 0;
const first = rocketWheelSlots(own, () => ran++, true)[0];
ok(
  first.id === "season:rocket-light" &&
    first.label === "Light a rocket" &&
    first.sub === "3 left" &&
    first.disabled !== true &&
    rocketActionLabel(own, true) === "Light a rocket (3 left)",
  "the equipment slot presents the saved quantity and the ambient action's label",
);
first.run();
ok(ran === 1, "the wheel calls the existing rocket action without storing another quantity");
own.seasonRockets = 2;
ok(rocketWheelSlots(own, () => {}, true)[0].sub === "2 left", "the wheel reads the current simulation quantity on every open");
own.interior = { x: 0, z: 0 };
ok(
  rocketWheelSlots(own, () => {}, true)[0].disabled === true &&
    rocketWheelSlots(own, () => {}, true)[0].showWhenDisabled === true &&
    rocketActionLabel(own, true) === null,
  "rockets remain visible but unavailable indoors",
);
own.interior = null;
ok(
  rocketWheelSlots(own, () => {}, false)[0].disabled === true && rocketActionLabel(own, false) === null,
  "the wheel follows the hands system's runtime availability gate",
);

if (bad) {
  console.error(`SOME FAILED (${bad})`);
  process.exit(1);
}
console.log("ALL OK");
