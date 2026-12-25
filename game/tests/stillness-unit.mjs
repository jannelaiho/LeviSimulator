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
const { HELD_MS, occupied, Stillness, STILL_MS } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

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

for (const type of ["pointerdown", "wheel"]) {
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

heard.keydown({ code: "KeyE" });
stand(STILL_MS * 3);
assert.equal(still.resting(), false, "no rest while a key is held, by a finger or for one");
heard.keyup({ code: "KeyE" });
settle();
heard.keydown({ code: "KeyE" });
stand(12_100);
assert.equal(still.resting(), false, "the longest hold in the game keeps the full pace to its end");
stand(HELD_MS);
assert.equal(still.resting(), true, "a key whose release got lost does not keep the phone awake for good");
heard.keydown({ code: "KeyE" });
heard.blur();
settle();

stand(STILL_MS * 2, { busy: true });
assert.equal(still.resting(), false, "no rest while busy");
settle();

stand(STILL_MS * 3, { each: (t) => (camera.position.x = 12 + 0.1 * Math.sin(t / 500)) });
assert.equal(still.resting(), false, "no rest while the camera sways");
stand(STILL_MS * 3, { each: () => (at.z += 0.00002) });
assert.equal(still.resting(), true, "a drift nobody can see does not keep it awake");

const doing = ({ acting = false, emote = 0, playerAnim = "", bar = false, guardKept = false, calm } = {}) =>
  occupied({ acting }, { emote }, { playerAnim, bar: { busy: bar } }, { guardKept }, calm);
assert.equal(doing(), false, "somebody who only stands is free to rest");
assert.equal(doing({ calm: 60 }), false, "also long after a fight");
for (const [what, act] of Object.entries({
  "a pose of work": { acting: true },
  "an emote indoors": { emote: 3 },
  "a dance in a room": { playerAnim: "dance" },
  "a bar game": { bar: true },
  "a raised guard": { guardKept: true },
  "a fight": { calm: 2 },
}))
  assert.equal(doing(act), true, `${what} keeps the full pace`);

console.log("STILLNESS PASSED");
