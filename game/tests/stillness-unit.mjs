import assert from "node:assert/strict";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/render/stillness.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { Stillness, STILL_MS } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let now = 1000;
globalThis.performance = { now: () => now };
const heard = {};
globalThis.window = { addEventListener: (type, fn) => (heard[type] = fn) };

const still = new Stillness();
const at = { x: 10, y: 2, z: 5 };
const camera = { position: { x: 12, y: 4, z: 5 }, quaternion: { x: 0, y: 0.6, z: 0, w: 0.8 } };
const stand = (ms, { busy = false, each } = {}) => {
  for (let t = 0; t < ms; t += 20) {
    now += 20;
    each?.(t);
    still.watch(at, camera, busy);
  }
};
const settle = () => {
  stand(STILL_MS + 100);
  assert.equal(still.resting(), true, "rests after a few seconds of standing");
};

stand(STILL_MS - 500);
assert.equal(still.resting(), false, "not at once");
settle();

for (const [what, move] of [
  ["a step", () => (at.x += 0.05)],
  ["a hop", () => (at.y += 0.05)],
  ["the camera moving", () => (camera.position.z += 0.05)],
  ["the camera turning", () => (camera.quaternion.y += 0.002)],
]) {
  move();
  stand(20);
  assert.equal(still.resting(), false, `${what} ends the rest`);
  settle();
}

for (const type of ["pointerdown", "keydown", "wheel"]) {
  heard[type]();
  assert.equal(still.resting(), false, `${type} ends the rest before the next picture`);
  settle();
}

heard.touchstart({ touches: [{}] });
stand(STILL_MS * 3);
assert.equal(still.resting(), false, "no rest while a finger is down");
heard.touchend({ touches: [] });
stand(STILL_MS - 500);
assert.equal(still.resting(), false, "nor just after it is lifted");
settle();

stand(STILL_MS * 2, { busy: true });
assert.equal(still.resting(), false, "no rest while busy");
settle();

stand(STILL_MS * 3, { each: (t) => (camera.position.x = 12 + 0.1 * Math.sin(t / 500)) });
assert.equal(still.resting(), false, "no rest while the camera sways");
stand(STILL_MS * 3, { each: () => (at.z += 0.00002) });
assert.equal(still.resting(), true, "a drift nobody can see does not keep it awake");

console.log("STILLNESS PASSED");
