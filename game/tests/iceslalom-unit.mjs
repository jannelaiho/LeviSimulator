import { build } from "./helpers/build.mjs";
import { installBrowserStubs, memStorage, noop } from "./helpers/browser.mjs";
import { fakeContext } from "./helpers/featureCtx.mjs";

const storage = memStorage();
installBrowserStubs({ storage });

const out = await build({
  stdin: {
    contents: `export * from "./src/iceslalom/rules.ts"; export * from "./src/sim/iceField.ts"; export { openTrip } from "./src/events/done.ts"; export { default as feature } from "./src/iceslalom/iceslalom.late.feature.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const R = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

let days = 0;
for (let d = 1; d <= 200; d++) {
  const w = R.windowAt((d - 1) * 1440 + 11 * 60 + 90 - 90 + 120);
  if (w) days++;
}
ok(R.windowAt(5) === null, "day 1 has no course");
ok(days > 30 && days < 110, `about a third of days have a course (${days}/200)`);
const w = [...Array(60).keys()].map((i) => R.windowAt(1440 * (i + 1) + 12 * 60 + 100)).find(Boolean);
ok(!!w && w.end - w.start === R.OPEN_MIN, "a window lasts OPEN_MIN world minutes");
ok(w && R.windowAt(w.start - 1) === null && R.windowAt(w.end) === null, "closed just before and at the end");

const lake = {
  lake: {
    id: "t",
    name: "t",
    kind: "lake",
    level: 0,
    area: 160000,
    inlets: [],
    outline: [
      [0, 0],
      [400, 0],
      [400, 400],
      [0, 400],
    ],
  },
  minX: 0,
  maxX: 400,
  minZ: 0,
  maxZ: 400,
  base: 40,
  spots: [],
  reeds: [],
  camp: null,
};
const c = R.layout(lake, { x: 200, z: 200 });
ok(!!c && c.gates.length === R.GATES, "a course fits a big lake");
ok(c && c.gates.every(([x, z]) => R.safeAt(lake, x, z)), "every gate is on safe ice");
const search = R.layoutSteps(lake, { x: 200, z: 200 });
let looks = 0;
let look = search.next();
for (; !look.done; look = search.next()) looks++;
ok(looks > 1 && JSON.stringify(look.value) === JSON.stringify(c), `a search in ${looks} steps finds the same course`);
ok(R.layout({ ...lake, base: 15 }, { x: 200, z: 200 }) === null, "thin ice gets no course");
ok(
  R.layout(
    {
      ...lake,
      maxX: 60,
      maxZ: 60,
      lake: {
        ...lake.lake,
        outline: [
          [0, 0],
          [60, 0],
          [60, 60],
          [0, 60],
        ],
      },
    },
    { x: 30, z: 30 },
  ) === null,
  "a pond too small gets no course",
);

ok(
  R.lightEnough("snowmobile") && R.lightEnough("kicksled") && !R.lightEnough("car") && !R.lightEnough("snowcat"),
  "only the light vehicles the ice carries may run",
);

const patched = { ...lake, spots: [{ x: 200, z: 200, r: 14, t: 5, why: "patch" }] };
const cp = R.layout(patched, { x: 200, z: 200 });
let clear = true;
if (cp)
  for (let i = 1; i < R.GATES; i++)
    for (let k = 0; k <= 12; k++)
      clear =
        clear &&
        R.safeAt(
          patched,
          cp.gates[i - 1][0] + ((cp.gates[i][0] - cp.gates[i - 1][0]) * k) / 12,
          cp.gates[i - 1][1] + ((cp.gates[i][1] - cp.gates[i - 1][1]) * k) / 12,
        );
ok(!cp || clear, "the line between the gates avoids a thin patch");

const run = { gate: 1, t: 0 };
let r = null;
for (let i = 1; i < R.GATES && !r; i++) r = R.stepRun(c, run, c.gates[i][0], c.gates[i][1], 1);
ok(r === "done" && run.t === R.GATES - 1, "driving the gates in order finishes the run");
const skip = { gate: 1, t: 0 };
R.stepRun(c, skip, c.gates[3][0], c.gates[3][1], 1);
ok(skip.gate === 1, "skipping a gate does not count it");
ok(R.stepRun(c, { gate: 1, t: 0 }, -500, -500, 1) === "lost", "driving away from the course drops the run");
ok(R.stepRun(c, { gate: 1, t: R.MAX_S }, c.gates[0][0], c.gates[0][1], 1) === "lost", "a run that takes too long is dropped");
ok(R.prizeFor(R.PAR_S, "snowmobile") > 0 && R.prizeFor(R.PAR_S + 0.1, "snowmobile") === 0, "only a run at or under par pays");
ok(R.parFor("kicksled") > R.parFor("snowmobile"), "the kick sled has a longer par than the snowmobile");
const DRIVEN = { snowmobile: 22.1, kicksled: 33.3 };
for (const [kind, t] of Object.entries(DRIVEN)) {
  const spare = R.parFor(kind) - t;
  ok(spare > 0 && spare < 5, `a clean ${kind} run timed in the game (${t} s) beats par, one with a missed gate (5 s) does not`);
}
let pathM = 0;
for (let i = 1; i < R.GATES; i++) pathM += Math.hypot(c.gates[i][0] - c.gates[i - 1][0], c.gates[i][1] - c.gates[i - 1][1]);
ok(pathM / 7 < R.parFor("kicksled") && pathM / 17 < R.parFor("snowmobile"), "par is reachable at each vehicle's top speed");

const PAID = "levi.iceslalom.paid";
const WORLD_DAY = 620000;
const features = { lakes: [{ ...lake.lake, id: "lake" }], roads: [], buildings: [] };
const visit = (character, { online = false, tripDay = 5 } = {}) => {
  R.openTrip(character);
  const dayShift = online ? WORLD_DAY - tripDay : 0;
  const handles = { net: { client: { isOnline: online } }, events: { setErrand: noop }, worldClock: { dayShift } };
  let frame;
  const sled = { id: 1, kind: "snowmobile", x: 0, z: 0 };
  const state = {
    time: (tripDay - 1) * 1440 + 720,
    player: { mode: "drive", x: 0, z: 0 },
    stats: { money: 0, fun: 0 },
    drive: { current: 1, vehicles: [sled] },
  };
  const slalom = R.feature.mount(
    fakeContext({
      get: (k) => handles[k],
      scene: { add: noop },
      world: { features, heightAt: () => 0 },
      onFrame: (_stage, fn) => (frame = fn),
      debug: noop,
    }),
  );
  slalom.force(state.time + dayShift * 1440);
  const tick = () => frame({ playing: true, paused: false, dt: 1, state });
  tick();
  return () => {
    for (const [x, z] of slalom.course.gates) {
      Object.assign(sled, { x, z });
      tick();
    }
    const won = state.stats.money;
    state.stats.money = 0;
    return won;
  };
};
const anna = {};
const race = visit(anna);
ok(race() > 0 && race() === 0, "a run under par is paid once a day");
ok(storage.getItem(PAID) === null, "offline the prize is not noted for the whole browser");
const kept = JSON.parse(JSON.stringify(anna));
ok(visit(kept)() === 0, "after a reload the same character is not paid again that day");
ok(visit(kept, { tripDay: 6 })() > 0, "the next day pays again");
ok(visit({})() > 0, "another character still gets the prize that day");
ok(visit({}, { online: true })() > 0 && visit({}, { online: true })() === 0, "online the browser remembers the prize");
storage.removeItem(PAID);
const tabs = [visit({}, { online: true }), visit({}, { online: true })];
ok(tabs[0]() > 0 && tabs[1]() === 0, "also when two tabs were open before the first one won it");
ok(storage.getItem(PAID) === String(WORLD_DAY), "and in the form the versions before read");

if (bad) process.exit(1);
