import assert from "node:assert/strict";
import { asReplay, header, LEAD_S, recordSounds, report, sceneOf, takeSounds } from "./e2e/helpers/soundLog.mjs";
import { loudness, smallSpeaker } from "./helpers/loudness.mjs";

const answers = [true, false, true];
const asked = [];
const player = { x: 10, z: 20, mode: "walk", venueId: null };
globalThis.window = {
  __leviAudio: {
    play(name, pos, opts) {
      asked.push([name, pos, opts]);
      return answers[asked.length - 1];
    },
  },
  __levi: { state: { time: 1440 + 23 * 60 + 58, player, interior: null }, camera: { position: { x: 10, y: 3, z: 24 } } },
};
const page = { evaluate: async (fn, arg) => fn(arg) };
await assert.rejects(takeSounds(page), /recordSounds was not called/);
await recordSounds(page);
await recordSounds(page);
const { play } = window.__leviAudio;
assert.equal(play.call(null, "cheer", { x: 17, y: 3.2, z: 9 }, { gain: 2, delay: 1.5 }), true, "the game gets the sound's own answer");
assert.equal(play("fwBoom", { x: Number.NaN, y: 0, z: 0 }), false, "a refused sound is still refused");
Object.assign(player, { mode: "inside", venueId: "v12" });
play("kippis", null, { bus: "ui" });
assert.deepEqual(asked[0], ["cheer", { x: 17, y: 3.2, z: 9 }, { gain: 2, delay: 1.5 }], "the sound reaches the game unchanged");
assert.equal(asked.length, 3, "recording twice plays each sound once");

const log = await takeSounds(page);
assert.deepEqual(await takeSounds(page), [], "a take empties the log");
log[1].ms = log[0].ms + 2000;
log[2].ms = log[0].ms + 2500;
const replay = asReplay(log);
assert.deepEqual(replay.place, { x: 10, z: 20, minute: 23 * 60 + 58, venue: null }, "the place is where the first sound was heard");
assert.deepEqual(
  replay.events.map((e) => [e.at, e.name, e.rel, e.played]),
  [
    [LEAD_S, "cheer", [7, 0.2, -15], true],
    [LEAD_S + 2, "fwBoom", null, false],
    [LEAD_S + 2.5, "kippis", null, true],
  ],
  "sounds keep their order, their gaps and their place as the listener heard it",
);
assert.deepEqual(replay.events[0].opts, { gain: 2, delay: 1.5 });
assert.equal(replay.seconds, Math.ceil(LEAD_S + 2.5 + 6), "the render lasts past the last sound");
assert.equal(asReplay([log[2]]).place.venue, "v12", "a sound heard indoors names the venue");
assert.throws(() => asReplay([]), /asked for no sound/);

const features = {
  venues: [
    { id: "v1", kind: "bar", door: [0, 0] },
    { id: "v2", kind: "cafe", door: [50, 0] },
    { id: "v3", kind: "hotel", door: [130, 0] },
    { id: "v4", kind: "club", door: [900, 900] },
  ],
};
assert.deepEqual(sceneOf("recorded", replay, features), { ...replay.place, crowd: 0 });
assert.deepEqual(sceneOf("cafe", replay, features), { x: 50, z: 0, minute: replay.place.minute, venue: "v2", crowd: 0 });
const square = sceneOf("square", replay, features);
assert.deepEqual([square.x, square.z, square.venue, square.crowd > 0], [68, 8, null, true], "the square is beside the venue with most neighbours");
assert.throws(() => sceneOf("recorded", { events: [] }, features), /--scene/);
assert.throws(() => sceneOf("restaurant", replay, features), /no restaurant/);
assert.throws(() => sceneOf("moon", replay, features), /unknown scene/);
assert.match(
  header("recorded", sceneOf("recorded", replay, features), replay),
  /x 10, z 20, first sound at 23:58\), 15 s, 3 sounds asked for, 1 of them not played/,
);

const level = { mean: -30.04, loud: -20.5, peak: -3 };
const lines = report(
  "all",
  {
    whole: level,
    phone: level,
    windows: [level, level, level],
    phoneWindows: [level, level, level],
    asked: 9,
    refused: [
      { name: "fwBoom", at: 5 },
      { name: "fwBoom", at: 25 },
      { name: "cheer", at: 26 },
    ],
    unknown: ["oldSound"],
    voices: 24,
  },
  10,
  4,
);
assert.match(lines[0], /^all: mean -30\.0 dB, loudest -20\.5, peak -3\.0, most voices 24$/);
assert.match(lines[2], /-30\/-21 -30\/-21 -30\/-21$/);
assert.match(lines[4], /3 of 9 \(fwBoom 2, cheer 1\), by window: 1 0 2$/, "refused sounds are counted in the window they were asked for");
assert.match(lines[5], /oldSound 1/);

const RATE = 24000;
const tone = (hz) => Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / RATE));
const lost = (hz) => loudness([tone(hz)], RATE, 0.4).loud - loudness([smallSpeaker(tone(hz), RATE)], RATE, 0.4).loud;
assert.ok(lost(100) > 30, `a phone speaker takes a 100 Hz tone away, lost ${lost(100).toFixed(1)} dB`);
assert.ok(lost(2000) < 0.5, `a phone speaker keeps a 2 kHz tone, lost ${lost(2000).toFixed(1)} dB`);

console.log("SOUND REPLAY PASSED");
