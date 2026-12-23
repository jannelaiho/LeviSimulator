import { build } from "./helpers/build.mjs";
import { anything, loadFeature, mountFeature } from "./helpers/featureCtx.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/ghost/model.ts"; export * from "./src/ghost/proto.ts"; export { fmtScore } from "./src/scores/proto.ts"; export { stay } from "./src/avanto/record.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const h = (x) => 100 - x / 10;
const piste = (o = {}) => ({
  id: "p1",
  name: "Test",
  type: "downhill",
  difficulty: "easy",
  area: false,
  points: [
    [1000, 0],
    [500, 0],
    [0, 0],
  ],
  ...o,
});
const c = m.buildCourse(piste(), h);
check(c && c.pts[0][0] === 0 && c.len === 1000, "a piste listed bottom first is read top to bottom");
check(m.buildCourse(piste({ ref: "7B;7C" }), h).name === "7B", "a course is named as the map labels it: the first ref");
check(m.buildCourse(piste(), h).name === "Test", "without a ref the OSM name is used");
check(m.buildCourse(piste({ name: "" }), h).name === "Piste", "with neither it is just Piste");
check(m.buildCourse(piste({ type: "nordic" }), h) === null, "a nordic trail is not a course");
check(m.buildCourse(piste({ area: true }), h) === null, "a piste area is not a course");
check(
  m.buildCourse(
    piste({
      points: [
        [0, 0],
        [100, 0],
      ],
    }),
    h,
  ) === null,
  "a short run is not a course",
);
check(m.buildCourse(piste(), () => 0) === null, "a flat one is not a course");

const hit = { s: 0, d: 0 };
m.project(c, 250, 30, hit);
check(Math.abs(hit.s - 250) < 1e-6 && Math.abs(hit.d - 30) < 1e-6, "a point beside the line projects onto it");
m.project(c, -50, 0, hit);
check(hit.s === 0, "a point above the top clamps to the top");
check(m.nearTop(c, 5, 5) && !m.nearTop(c, 40, 0), "the start is the top end");

const mk = (speed) => {
  const r = new m.Recorder();
  r.start();
  const T = 1000 / speed;
  for (let t = 0; t < T; t += 0.05) r.push(t, t * speed, 0, 0, t * speed, 0, 0);
  return r.finish(T, 1000, 0, 0, 1000, 0, 0);
};
const best = mk(20);
check(Math.abs(best.time - 50) < 1e-9 && best.d.length / m.STRIDE >= 200, "a run is sampled four times a second");
check(Math.abs(m.ghostTimeAt(best, 500) - 25) < 0.3, "the ghost passed the middle at about half the time");
check(Math.abs(m.gap(best, 26, 500) - 1) < 0.3, "a second late at the middle is about +1");
check(m.gap(best, 20, 500) < -4, "early is negative");
const g = [0, 0, 0, 0, 0, 0];
check(m.ghostAt(best, 10, g) && Math.abs(g[0] - 200) < 8, "the ghost is where it was 10 s in");
check(!m.ghostAt(best, 60, g), "the ghost is over after its time");
check((m.fmtTime(102.34) === "1:42.3" && m.fmtTime(7.05) === "0:07.1") || m.fmtTime(7.05) === "0:07.0", "times read m:ss.t");
check(m.fmtTime(9.96) === "0:10.0" && m.fmtTime(59.97) === "1:00.0" && m.fmtTime(9.94) === "0:09.9", "a time that rounds up never reads 0:010.0 or 0:60.0");
const plain = { unit: "time" };
check(
  m.fmtScore(plain, 59.6) === "1:00" && m.fmtScore(plain, 65) === "1:05" && m.fmtScore({ ...plain, digits: 2 }, 69.999) === "1:10.00",
  "nor on a score board",
);
check(m.stay(59.97) === "1:00.0" && m.stay(59.9) === "59.9 s", "nor in the ice hole");
check(m.fmtGap(1.24) === "+1.2" && m.fmtGap(-0.86) === "−0.9" && m.fmtGap(0.01) === "0.0", "gaps read with a sign");

const back = m.parseBook(m.stringifyBook({ p1: best }));
check(back.p1 && back.p1.time === 50 && back.p1.d.length === best.d.length, "a saved run reads back");
check(Object.keys(m.parseBook("not json")).length === 0 && Object.keys(m.parseBook(null)).length === 0, "bad or missing saves give nothing");
check(Object.keys(m.parseBook(JSON.stringify({ a: { t: 5, d: [1, 2, 3] }, b: { t: "x", d: [] } }))).length === 0, "a malformed run is skipped");

const sam = (t, speed) => {
  const r = new m.Recorder();
  r.start();
  for (let k = 0; k < t; k += 0.05) r.push(k, k * speed + 0.04, 3 * Math.sin(k), 3.3 * Math.sin(k), k * speed, k % 3 === 0 ? 1 : 0, 0.1 * Math.sin(k));
  return r.finish(t, t * speed, 0, 0, t * speed, 0, 0);
};
const run = sam(120, 20);
const packed = m.packRun(run);
check(packed.length < run.d.length * 4, `a two minute run packs small (${packed.length} chars for ${run.d.length} numbers)`);
const un = m.unpackRun(packed, run.time);
check(un && un.d.length === run.d.length && run.d.every((v, i) => Math.abs(v - un.d[i]) < 0.006), "a packed run unpacks to the same run");
check(m.plausibleRun(un), "a normal run is plausible");
check(!m.plausibleRun({ time: 5, d: un.d }) && !m.plausibleRun({ time: 2000, d: un.d }), "a time that does not match the samples is not");
const jump = { time: run.time, d: [...un.d] };
jump.d[m.STRIDE * 40] += 500;
check(!m.plausibleRun(jump), "a teleport inside a run is not");
check(!m.plausibleRun(sam(4, 20)), "a run under the minimum time is not");
check(m.unpackRun("1,2,3", 20) === null && m.unpackRun(12, 20) === null && m.unpackRun(packed.replace(/,/, ",;"), 20) === null, "malformed text is refused");
check(m.unpackRun("x".repeat(m.GHOST_MAX_CHARS + 1), 20) === null, "an oversized run is refused");

const moving = { time: 0.5, len: 10, d: [0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0] };
check(
  m.ghostSpeed(moving, 0.1) === 4 && m.ghostSpeed(moving, 0.3) === 0 && m.ghostSpeed(moving, 9) === 0,
  "a ghost knows how fast it goes, and that it stopped",
);
check(m.ghostSpeed({ ...moving, d: [] }, 0) === 0, "an empty run does not move");

const { M: F } = await loadFeature(`export { default as ghost } from "./src/ghost/ghost.feature.ts";`);
const plates = [];
document.createElement = () => {
  const on = new Set();
  const el = {
    style: {},
    innerHTML: "",
    setAttribute() {},
    append() {},
    remove() {},
    classList: { add: (c) => on.add(c), remove: (c) => on.delete(c), toggle: (c, want) => (want ? on.add(c) : on.delete(c)) },
    shows: () => (on.has("on") ? el.innerHTML : ""),
  };
  plates.push(el);
  return el;
};
document.head = document.body = { append() {}, appendChild() {} };
const line = (id, from, to) => ({
  id,
  type: "downhill",
  name: id,
  points: [
    [from, 0],
    [(from + to) / 2, 0],
    [to, 0],
  ],
});
const world = anything({ heightAt: (x) => 1000 - x * 0.3, features: { pistes: [line("upper", 0, 300), line("lower", 300, 700)] } });
const skier = { x: 0, z: 0, yaw: -Math.PI / 2, mode: "ski", speed: 15, tuck: false, plough: false, steer: 0 };
const { handle, run: play } = mountFeature(F.ghost, { player: skier }, { own: { world } });
const plate = plates.find((e) => e.className?.includes("ghost-plate"));
const skiTo = (x) => {
  while (skier.x < x) {
    skier.x += 1.5;
    play(0.1);
  }
};
skiTo(282);
check(/first run saved/.test(plate.shows()), "the time shows at the bottom");
skiTo(330);
check(handle.active()?.id === "lower" && /first run saved/.test(plate.shows()), "the time stays up when the next piste starts right there");
skiTo(420);
check(handle.active()?.id === "lower" && plate.shows() === "", "it goes away after its seven seconds");
skiTo(682);
check(/first run saved/.test(plate.shows()), "the second piste shows its time too");
skier.x = 300;
play(0.1);
skiTo(360);
check(/^<b class="(ahead)?">/.test(plate.shows()), "the same piste again shows the gap to the ghost at once");

console.log(failures ? "SOME FAILED" : "ALL OK");
process.exit(failures ? 1 : 0);
