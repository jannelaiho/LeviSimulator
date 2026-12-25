import { installBody } from "./helpers/body.mjs";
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

const { M: F, storage } = await loadFeature(
  `export { installBody } from "./src/npc/body/mesh.ts"; export { default as ghost } from "./src/ghost/ghost.feature.ts"; export { PerPiste } from "./src/ghost/perPiste.ts";`,
);
installBody(F);
const plates = [];
document.createElement = () => {
  const on = new Set();
  const el = {
    style: {},
    innerHTML: "",
    isConnected: true,
    replaceChildren() {},
    querySelector: () => null,
    after() {},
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

const stored = (k) => JSON.parse(storage.getItem(`levisim.ghost.${k}`) ?? "{}");
const times = () => Object.fromEntries(Object.entries(stored("v1")).map(([id, r]) => [id, r.t]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pistes = Array.from({ length: 44 }, (_, i) => line(`p${i}`, i * 1000, i * 1000 + 300));
const hills = anything({ heightAt: (x) => 100000 - x * 0.3, features: { pistes } });
const openTab = (id) => {
  const player = { ...skier, x: 0, mode: "walk" };
  const sent = [];
  const served = {
    "/ghost/index": { pistes: {} },
    "/ghost": { rows: [[1, "Rival", best.time, "r1", 0]] },
    "/ghost/run": { nick: "Rival", time: best.time, run: m.packRun(best) },
  };
  const call = async (method, path, body) => (method === "POST" ? (sent.push(`${body.p} ${body.t.toFixed(1)}`), { status: 200, ok: true }) : served[path]);
  const link = { uploads: true, online: () => true, char: () => ({ id }), nick: () => id, call };
  const extras = [];
  const placed = [];
  const t = mountFeature(
    F.ghost,
    { player },
    { own: { world: hills }, handles: { scores: { link, extras, placed: (key, who) => placed.push(`${who} ${key}`) } } },
  );
  const ski = (i, step) => {
    Object.assign(player, { x: i * 1000, mode: "ski" });
    t.run(0.1);
    while (player.x < i * 1000 + 290) {
      player.x += step;
      t.run(0.1);
    }
    player.mode = "walk";
    t.run(0.1);
  };
  // opens the "Piste ghosts" page, the piste (listed once it has a run), and presses the first row that says `label`
  const race = async (name, label) => {
    const press = async (text) => {
      const at = plates.findLastIndex((e) => e.textContent === text);
      plates
        .slice(0, at)
        .findLast((e) => e.onclick)
        .onclick();
      await settle();
    };
    extras[0].render(document.createElement("div"));
    await settle();
    await press(name);
    await press(label);
  };
  const plateText = plates.findLast((e) => e.className?.includes("ghost-plate"));
  return { ski, sent, placed, race, plate: () => plateText.shows(), handle: t.handle };
};
const settle = () => new Promise((done) => setTimeout(done, 0));
const fresh = () => ["v1", "rival.v1", "sent.v1", "owner.v1"].forEach((k) => storage.removeItem(`levisim.ghost.${k}`));

for (const [first, second] of [
  [0, 1],
  [1, 0],
]) {
  fresh();
  const tabs = [openTab("aino"), openTab("bertta")];
  tabs[first].ski(first, 2);
  tabs[second].ski(second, 2);
  tabs[first].ski(first + 2, 2);
  await settle();
  check(same(Object.keys(times()).sort(), ["p0", "p1", `p${first + 2}`].sort()), `both tabs keep their runs, tab ${first} first`);
  check(stored("owner.v1").p0 === "aino" && stored("owner.v1").p1 === "bertta", "and each run its character");
  check(
    same(
      tabs[first].placed,
      [first, first + 2].map((i) => `${first ? "bertta" : "aino"} ghost:p${i}`),
    ),
    "and those ahead there are looked at again",
  );
  check(tabs[0].handle.own("p0") && !tabs[1].handle.own("p0"), "and only that character calls it their own");
  check(same(Object.keys(stored("sent.v1")).sort(), ["aino/p0", "bertta/p1", `${first ? "bertta" : "aino"}/p${first + 2}`].sort()), "and what was sent");
}

fresh();
let [a, b] = [openTab("aino"), openTab("bertta")];
a.ski(0, 2);
await settle();
b.ski(0, 3);
await settle();
const fastest = times().p0;
a.ski(0, 2.5);
await settle();
check(a.plate().includes(`best ${m.fmtTime(fastest)}`), "an open tab knows the faster run that another one saved");
check(times().p0 === fastest && stored("owner.v1").p0 === "bertta", "the faster run on the same piste stays, with its character");
check(a.sent.length === 1 && b.sent.length === 1, "a run that another tab beat is not sent");
a.ski(0, 4);
await settle();
check(times().p0 < fastest && stored("owner.v1").p0 === "aino" && a.sent.length === 2, "a still faster one replaces it");
check(Math.abs(openTab("aino").handle.book().p0.time - times().p0) < 1e-9, "the next visit races it");

fresh();
[a, b] = [openTab("aino"), openTab("bertta")];
for (let i = 0; i < 44; i++) (i % 2 ? a : b).ski(i, 4);
check(
  same(
    Object.keys(times()),
    pistes.slice(4).map((p) => p.id),
  ),
  "two tabs together keep the forty newest pistes",
);
a.ski(4, 6);
b.ski(0, 4);
check(!!times().p4 && !times().p5 && !!times().p0, "an improved run counts as new");

const { setItem } = storage;
const { warn } = console;
const whileFull = async (play) => {
  // the small blocks still fit when the runs no longer do
  storage.setItem = (k, v) => {
    if (k === "levisim.ghost.v1") throw new Error("quota");
    setItem(k, v);
  };
  console.warn = () => {};
  await play();
  storage.setItem = setItem;
  console.warn = warn;
};
fresh();
[a, b] = [openTab("aino"), openTab("bertta")];
await whileFull(() => {
  a.ski(0, 2);
  a.ski(1, 4);
});
b.ski(0, 3);
const kept = times().p0;
a.ski(2, 2);
await settle();
check(times().p0 === kept && stored("owner.v1").p0 === "bertta", "a run that a full storage refused does not take back a faster one");
check(!!times().p1 && !!times().p2 && stored("owner.v1").p1 === "aino", "it is written with the next one otherwise");

fresh();
storage.setItem("levisim.ghost.v1", m.stringifyBook({ p7: best }));
[a, b] = [openTab("aino"), openTab("bertta")];
b.ski(0, 2);
await whileFull(async () => {
  a.ski(0, 3);
  a.ski(7, 0.5);
  await settle();
});
check(stored("owner.v1").p0 === "bertta" && stored("owner.v1").p7 === "aino", "nor does it claim the older run that is still stored");

await whileFull(async () => {
  a.ski(0, 4);
  await settle();
});
check(stored("owner.v1").p0 === "bertta" && a.sent.filter((x) => x.startsWith("p0 ")).length === 2, "but it is sent as this character's");

fresh();
const forty = Object.fromEntries(pistes.slice(0, 40).map((p) => [p.id, best]));
storage.setItem("levisim.ghost.v1", m.stringifyBook(forty));
a = openTab("aino");
await whileFull(() => a.ski(41, 2));
check(!!a.handle.book().p0 && !!times().p0, "and the oldest run is not forgotten for it");

fresh();
a = openTab("aino");
a.ski(0, 2);
await settle();
const [stale, staleOwner] = ["v1", "owner.v1"].map((k) => storage.getItem(`levisim.ghost.${k}`));
a.ski(0, 4);
a.ski(1, 2);
await settle();
const mine = times();
storage.setItem("levisim.ghost.v1", stale);
storage.setItem("levisim.ghost.owner.v1", staleOwner);
a.ski(2, 2);
check(times().p0 === mine.p0 && times().p1 === mine.p1 && stored("owner.v1").p1 === "aino", "what a tab of an older version overwrote is written back");

fresh();
storage.setItem("levisim.ghost.rival.v1", JSON.stringify({ p3: "broken", p4: { id: "r0", nick: "Old", time: best.time, r: m.packRun(best) } }));
[a, b] = [openTab("aino"), openTab("bertta")];
a.ski(0, 2);
b.ski(1, 2);
a.ski(3, 2);
check(!!times().p3, "a broken rival does not stop the run");
await a.race("p0", "1. Rival");
await b.race("p1", "1. Rival");
check(same(Object.keys(stored("rival.v1")), ["p4", "p0", "p1"]), "the rivals chosen in two tabs are both kept");
check(a.handle.rival("p0")?.nick === "Rival" && a.handle.rival("p4")?.nick === "Old", "and raced");
await a.race("p0", "Your best");
await b.race("p1", "1. Rival");
check(same(Object.keys(stored("rival.v1")), ["p4", "p1"]), "one let go in a tab does not come back from the other");
for (let i = 10; i < 18; i++) {
  a.ski(i, 2);
  await a.race(`p${i}`, "1. Rival");
}
check(Object.keys(stored("rival.v1")).length === 8 && !stored("rival.v1").p4, "eight are kept, the oldest go first");

fresh();
const old = m.parseBook(m.stringifyBook({ p5: best, p6: mk(25) }));
storage.setItem("levisim.ghost.v1", m.stringifyBook(old));
a = openTab("aino");
check(same(a.handle.book(), old), "runs saved before owners were kept open as they are");
a.ski(0, 2);
check(same(m.parseBook(storage.getItem("levisim.ghost.v1")).p5, old.p5) && Object.keys(times()).join() === "p5,p6,p0", "and stay when a new one is saved");
a.ski(5, 0.5);
await settle();
check(stored("owner.v1").p5 === "aino" && a.sent.some((x) => x.startsWith("p5 ")), "the first character to start there claims the run and sends it");

check((await a.handle.race("p2", "r1")) && a.handle.rival("p2")?.id === "r1", "a rival's run named by its id is the one raced");

const rivalsTab = () => new F.PerPiste({ key: "rivals", read: JSON.parse, text: JSON.stringify, max: 3 });
storage.setItem("rivals", JSON.stringify({ x: "old", y: "old" }));
[a, b] = [rivalsTab(), rivalsTab()];
const pick = (tab, id, who) => {
  tab.set(id, who);
  tab.write();
};
pick(a, "x", undefined);
pick(b, "y", "new");
check(storage.getItem("rivals") === '{"y":"new"}', "a rival let go in one tab does not come back from another");
pick(a, "y", "newer");
b.refresh();
check(b.get("y") === "newer", "the last choice on a piste counts in both");
pick(a, "p", "1");
pick(b, "q", "2");
pick(a, "r", "3");
check(storage.getItem("rivals") === '{"p":"1","q":"2","r":"3"}', "the oldest choice goes first");
storage.removeItem("rivals");
b.refresh();
check(b.get("q") === "2", "emptied storage does not take away what the page knows");

console.log(failures ? "SOME FAILED" : "ALL OK");
process.exit(failures ? 1 : 0);
