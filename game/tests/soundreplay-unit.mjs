import assert from "node:assert/strict";
import { against, asReplay, header, LEAD_S, recordSounds, report, sceneOf, soundWarnings, takeSounds } from "./e2e/helpers/soundLog.mjs";
import { loudness, OCTAVES_HZ, octaveLevels, smallSpeaker } from "./helpers/loudness.mjs";

const answers = [true, false, true];
const asked = [];
const player = { x: 10, y: 1, z: 20, mode: "walk", venueId: null };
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

play("fwBoomFar", { x: 310, y: 51, z: 20 }, { bus: "amb", outside: true });
play("fwBoomFar", { x: 310, y: 51, z: 20 }, { bus: "amb" });
const [throughWall, inRoom] = asReplay(await takeSounds(page)).events;
assert.deepEqual(throughWall.rel, [300, 50, 0], "indoors a sound from outside is placed from where the player went in");
assert.deepEqual(inRoom.rel, [300, 48, -4], "any other sound is placed from the camera");

assert.equal(soundWarnings(), null, "a recording that began outdoors, or stays in its room, is no trouble");
Object.assign(player, { mode: "walk", venueId: null });
await takeSounds(page);
const warned = soundWarnings();
assert.match(warned, /^WARNING .*began in v12 .*`export const keep = true`/, "a player put out of the room is named with the way to stay in it");
assert.equal(soundWarnings(), null, "each warning is given once");
await takeSounds(page);
assert.equal(soundWarnings(), null, "the next take starts from where the player is now");
const goTo = (mode, venueId) => Object.assign(player, { mode, venueId });
goTo("inside", "v12");
await takeSounds(page);
goTo("walk", null);
play("cheer", null, {});
goTo("inside", "v12");
await takeSounds(page);
assert.match(soundWarnings(), /began in v12/, "back in the room by the end, but a sound was heard outside");
goTo("walk", null);
await takeSounds(page);
soundWarnings();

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

const band = (hz, loud, mean) => ({ hz, loud, mean });
const room = { whole: level, phone: level, bands: [band(125, -20, -24), band(500, -30, -31), band(2000, -40, -42)] };
const bangs = { bands: [band(125, -30, -50), band(500, -36.4, -60), band(2000, -50, -70)] };
const set = against(bangs, room, 0.4);
assert.match(set[0], /^ {2}the room without them: mean -30\.0 dB, loudest -20\.5; phone speaker: mean -30\.0, loudest -20\.5$/);
assert.match(set[1], /loudest 0\.4 s over the room's mean, by octave: 125 Hz -6, 500 Hz -5, 2 kHz -8$/);
assert.match(set[2], /clearest: -5 dB at 500 Hz; on a phone speaker \(500 Hz and up\): -5 dB at 500 Hz$/, "a phone speaker plays nothing under 500 Hz");
const bassOnly = against({ bands: [band(125, -30, -50), band(500, -120, -120), band(2000, -120, -120)] }, room, 0.4);
assert.match(bassOnly[2], /clearest: -6 dB at 125 Hz; on a phone speaker \(500 Hz and up\): nothing$/);
assert.match(against({ bands: room.bands.map((b) => band(b.hz, -120, -120)) }, room, 0.4)[1], /the sounds alone are silent/);
const bassRoom = { ...room, bands: [band(125, -20, -24), band(500, -30, -31), band(2000, -120, -120)] };
const overBass = against(bangs, bassRoom, 0.4);
assert.match(overBass[1], /125 Hz -6, 500 Hz -5, 2 kHz alone$/);
assert.match(
  overBass[2],
  /clearest: alone at 2 kHz; on a phone speaker \(500 Hz and up\): alone at 2 kHz$/,
  "an octave where the room is silent gets no number",
);
const emptyRoom = { ...room, bands: room.bands.map((b) => band(b.hz, -120, -120)) };
assert.match(against(bangs, emptyRoom, 0.4)[1], /the room alone is silent/);

const RATE = 24000;
const tone = (hz) => Float32Array.from({ length: RATE }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / RATE));
const lost = (hz) => loudness([tone(hz)], RATE, 0.4).loud - loudness([smallSpeaker(tone(hz), RATE)], RATE, 0.4).loud;
assert.ok(lost(100) > 30, `a phone speaker takes a 100 Hz tone away, lost ${lost(100).toFixed(1)} dB`);
assert.ok(lost(2000) < 0.5, `a phone speaker keeps a 2 kHz tone, lost ${lost(2000).toFixed(1)} dB`);

const octaves = octaveLevels([tone(1000)], RATE, 0.4);
const at = (hz) => octaves.find((b) => b.hz === hz);
assert.deepEqual(
  octaves.map((b) => b.hz),
  OCTAVES_HZ,
);
assert.ok(Math.abs(at(1000).mean + 9.03) < 1, `a 1 kHz tone of half scale is about -9 dB in its own octave, got ${at(1000).mean.toFixed(1)}`);
assert.ok(Math.abs(at(1000).loud - at(1000).mean) < 0.3, "a steady tone is as loud everywhere");
for (const hz of [250, 4000]) assert.ok(at(hz).mean < at(1000).mean - 30, `two octaves away a tone is gone, ${hz} Hz got ${at(hz).mean.toFixed(1)}`);
const burst = tone(1000).map((v, i) => (i < RATE / 10 ? v : 0));
const burstAt = octaveLevels([burst, burst], RATE, 0.1).find((b) => b.hz === 1000);
assert.ok(
  Math.abs(burstAt.loud + 6.02) < 1 && burstAt.mean < burstAt.loud - 9,
  `the loudest stretch of a short sound in two channels, got ${burstAt.loud.toFixed(1)} and ${burstAt.mean.toFixed(1)}`,
);
assert.equal(octaveLevels([new Float32Array(RATE)], RATE)[0].mean, -120, "silence has a floor");

console.log("SOUND REPLAY PASSED");
