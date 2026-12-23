import { readFileSync } from "node:fs";
import { installBody } from "./helpers/body.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildArt } from "./helpers/art.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `
export { installBody } from "./src/npc/body/mesh.ts";
export * from "./src/peasoup/rules.ts";
export * from "./src/peasoup/sim.ts";
export { MustardRow } from "./src/peasoup/row.ts";
export { seasonAt } from "./src/season/calendar.ts";
export { wx } from "./src/weather/state.ts";
export { styleMenu } from "./src/sim/items.ts";
export { counterChoices, COUNTER_GROUPS, COUNTER_REST } from "./src/ui/counterChoices.ts";
export { layoutChoices } from "./src/ui/choiceLayout.ts";
export { newState, serialize, deserialize, TICK } from "./src/sim/state.ts";
export { step } from "./src/sim/index.ts";
export { applyCommand } from "./src/sim/commands.ts";
export { makeLayout, makeCollider } from "./src/interiors/layout.ts";
export { InteriorLife } from "./src/interiors/life.ts";
export { tuikkuMenu } from "./src/interiors/tuikku.ts";
export * as L from "./src/jobs/lesson.ts";
`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBody(M);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const helsinki = (y, mo, d, h, mi = 0) => M.seasonAt(Date.UTC(y, mo - 1, d, h - 2, mi));
const THURSDAY = helsinki(2027, 1, 14, 12);
const FRIDAY = helsinki(2027, 1, 15, 12);
const EVE = helsinki(2026, 12, 24, 12);
ok(!helsinki(2027, 1, 13, 23, 59).soupDay && helsinki(2027, 1, 14, 0).soupDay, "the soup day starts at midnight in Finland");
ok(helsinki(2027, 1, 14, 23, 59).soupDay && !helsinki(2027, 1, 15, 0).soupDay, "and ends at the next one");
ok(M.seasonAt(Date.UTC(2027, 5, 9, 21, 30)).soupDay && !M.seasonAt(Date.UTC(2027, 5, 10, 21, 30)).soupDay, "in summer time too");

const sells = (style, season, hour) => {
  M.wx.season = season;
  return M.styleMenu(style, hour)[0].id === "hernekeitto";
};
for (const style of ["lappish", "cafe", "kiosk"]) {
  ok(sells(style, THURSDAY, 12) && sells(style, THURSDAY, 2) && sells(style, THURSDAY), `${style}: soup is first on the list all Thursday`);
  ok(
    !M.styleMenu(style, 12)
      .slice(1)
      .some((e) => e.id === "hernekeitto"),
    `${style}: and there once`,
  );
  ok(!sells(style, FRIDAY, 12), `${style}: none on Friday`);
  ok(sells(style, EVE, 12) && !sells(style, EVE, 15), `${style}: on Christmas Eve until 15:00`);
}
ok(!sells("asian", THURSDAY, 12) && !sells("pub", THURSDAY, 12), "the ramen place and the pub keep to their own");
M.wx.season = EVE;
ok(M.tuikkuMenu("counter", () => 0, 15).items[0].id !== "hernekeitto", "the fell top stops at 15:00 on Christmas Eve too");
M.wx.season = THURSDAY;
ok(M.tuikkuMenu("counter", () => 0, 12).items[0].id === "hernekeitto", "the fell-top self-service has it");
ok(
  M.tuikkuMenu("bar", () => 0, 12).items.every((e) => e.id !== "hernekeitto"),
  "its bar does not",
);

const extras = ["hunt:sell", "crime:shift"].map((id) => ({ kind: "action", id, label: id }));
const menus = [...["lappish", "cafe", "kiosk"].map((q) => M.styleMenu(q, 12)), M.tuikkuMenu("counter", () => 0, 12).items];
for (const menu of menus) {
  const choices = M.counterChoices([...menu, ...extras], 100, () => 1);
  const first = M.layoutChoices(choices, M.COUNTER_GROUPS, M.COUNTER_REST)?.[0];
  ok(
    first?.kind === "item" && choices[first.item].id === "hernekeitto",
    `the soup is the first choice at the counter, not inside a group (${menu.length} dishes)`,
  );
}

ok(M.soupQueue(THURSDAY, 11) && !M.soupQueue(THURSDAY, 15) && !M.soupQueue(FRIDAY, 11), "people queue at lunch on Thursday");
ok(M.soupQueue(EVE, 11) && !M.soupQueue(EVE, 12), "on Christmas Eve the queue goes home at noon");

const { venues } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
let rooms = 0;
let blocked = "";
let wrong = "";
for (const v of venues)
  for (const area of [0, 60, 400, 2000]) {
    const lay = M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area });
    const queue = lay.spots.filter((q) => q.soup);
    if (!queue.length) continue;
    rooms++;
    const col = M.makeCollider(lay);
    const others = lay.spots.filter((q) => !q.soup && q.act !== "staff" && q.p < 0.6);
    for (const q of queue) {
      if (!col.open(q.x, q.z, 0.05) || col.collide({ x: q.x, z: q.z }, 0.2)) blocked = `${v.name} ${area}: ${q.x}, ${q.z}`;
      if (others.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < 0.4)) blocked = `${v.name} ${area}: on top of another guest`;
    }
    if (queue.length < 2) blocked = `${v.name} ${area}: nobody to argue with`;
    const life = new M.InteriorLife();
    const standing = (season, hour) => {
      M.wx.season = season;
      life.setLayout(lay);
      life.setHour(hour);
      return life.activeSpots.filter((q) => q.soup).length;
    };
    if (standing(THURSDAY, 12) !== queue.length || standing(THURSDAY, 16) || standing(FRIDAY, 12) || standing(EVE, 13)) wrong = v.name;
  }
ok(rooms > 8 && !blocked, `the queue stands on free floor in every lunch place (${rooms} rooms) ${blocked}`);
ok(!wrong, `the queue is there on Thursday at lunch only ${wrong}`);

const DT = 1 / 60;
const world = { interior: () => null, features: { venues: [] }, heightAt: () => 0 };
const eater = () => {
  const s = M.newState(0, 0, 5);
  s.player.mode = "inside";
  s.stats.hasSkis = true;
  M.applyCommand(s, { type: "buy", item: "hernekeitto" }, world);
  return s;
};
const skiing = (s, v) => {
  Object.assign(s.player, { mode: "ski", grounded: true, vx: 0, vy: 0, vz: -v });
  return s;
};
const run = (s, secs, v) => {
  let gained = 0;
  for (let t = 0; t < secs; t += DT) {
    if (v !== undefined) s.player.vz = -v;
    const before = Math.abs(s.player.vz);
    M.tickSoup(s, DT);
    gained += Math.abs(s.player.vz) - before;
  }
  return gained;
};

let s = eater();
ok(s.soup && s.stats.money === 2500 - 13, "a bowl costs €13 and takes effect");
for (const [why, how] of [
  ["indoors", { mode: "inside", grounded: true }],
  ["on foot", { mode: "walk", grounded: true }],
  ["in the air", { mode: "ski", grounded: false }],
  ["sliding on the backside", { mode: "ski", grounded: true, butt: true }],
]) {
  Object.assign(s.player, { vx: 0, vz: -3, butt: false }, how);
  run(s, 30, 3);
  ok(s.soup.pushes === 0, `nothing happens ${why}`);
}
s.player.butt = false;
skiing(s, 8);
const gained = run(s, 60, 8);
ok(s.soup.pushes >= 4 && s.soup.pushes <= 8, `a minute of skiing brings a push every ten seconds or so (${s.soup.pushes})`);
const each = gained / s.soup.pushes;
ok(each > 2.5 && each < 4.5, `each push adds about ${(each * 3.6).toFixed(0)} km/h`);
ok(s.events.filter((e) => /push from behind/.test(e.text)).length === 1, "it is explained once");
const counted = M.soupSim.gained;
ok(Math.abs(counted - gained) < 0.2, "every bit of added speed is counted");
ok(run(skiing(eater(), 21), 60, 21) === 0, "at 75 km/h it adds nothing");
ok(M.soupSim.gained === counted, "and nothing is counted then");
s = skiing(eater(), 8);
s.player.plough = true;
ok(run(s, 60, 8) === 0, "nor in the snowplough");
s = skiing(eater(), 8);
s.stats.xcSkis = "classic";
run(s, 60, 8);
ok(s.soup.pushes === 0, "cross-country is left alone");

const slope = {
  ...world,
  features: { venues: [], lifts: [], pistes: [], roads: [], spawns: [] },
  heightAt: (_x, z) => -0.12 * z,
  normalAt: (_x, _z, o) => Object.assign(o, { x: 0, y: 1 / Math.hypot(0.12, 1), z: 0.12 / Math.hypot(0.12, 1) }),
  pisteAt: () => null,
  isOnRoad: () => false,
  collide: () => false,
  liftPath: () => null,
};
s = eater();
Object.assign(s.player, { mode: "ski", grounded: true, vz: 4 });
const idle = { forward: 0, right: 0, run: false, jump: false, jumpHeld: false, jumpCharge: false, jumpRelease: false, camYaw: 0 };
for (let t = 0; t < 20; t += M.TICK) M.step(s, idle, [], slope, M.TICK);
ok(s.soup.pushes >= 1 && M.soupSim.gained > counted, `the game itself runs it on a slope (${s.soup.pushes} in 20 s)`);

s = skiing(eater(), 8);
run(s, 200, 8);
const kept = M.deserialize(M.serialize(s));
ok(Math.abs(kept.soup.left - s.soup.left) < 1e-6, "a saved game keeps what is left");
M.applyCommand(Object.assign(s, { player: { ...s.player, mode: "inside" } }), { type: "buy", item: "hernekeitto" }, world);
ok(s.soup.left === M.SOUP_S && /Second bowl/.test(s.venueLine), "a second bowl starts the time again and adds nothing on top");
run(s, M.SOUP_S + 1);
ok(!s.soup, "and then it is over");

s = skiing(eater(), 8);
M.soupSim.held = () => true;
run(s, 60, 8);
ok(s.soup.pushes === 0, "in a race the soup keeps quiet");
M.soupSim.held = null;
run(s, 1.5, 8);
ok(s.soup.pushes === 1, "and makes up for it right after");
M.soupSim.held = () => true;
ok(run(s, 2, 8) === 0, "a push that is under way stops when a contest starts");
M.soupSim.held = null;

const said = [];
const people = [{ id: "guest" }, { id: "a", soup: true }, { id: "b", soup: true }];
let there = people;
const row = new M.MustardRow({ people: () => there, say: (from, who, text) => said.push([from.id, who, text]) });
const listen = (secs, season, hour, room = "v1") => {
  said.length = 0;
  for (let t = 0; t < secs; t += 0.1) row.update(0.1, room, season, hour);
  return said;
};
ok(listen(30, FRIDAY, 12).length === 0 && listen(30, THURSDAY, 16).length === 0, "no row on a Friday, or after lunch");
listen(33, THURSDAY, 12);
ok(said.length === M.ROWS[0].length && said.every(([id, , text], i) => id === "ab"[i % 2] && text === M.ROWS[0][i].text), "two people in the queue take turns");
listen(45, THURSDAY, 12);
ok(said[0]?.[2] === M.ROWS[1][0].text, "after a rest they find something new");
listen(4, THURSDAY, 12, "v2");
ok(said.length === 1 && said[0][0] === "a", "a new room starts from the first line");
there = people.slice(0, 2);
ok(listen(30, THURSDAY, 12, "v3").length === 0, "one person alone does not argue");
there = people;
ok(listen(30, EVE, 11, "v4").at(-1)?.[2] === M.EVE_ROW.at(-1).text, "on Christmas Eve they make peace");
ok(listen(30, EVE, 12.5, "v5").length === 0, "and after noon nobody argues");

const { lifts, pistes } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
const lesson = (school, full) => {
  const cls = new M.L.SkiClass(school);
  const { points } = pistes.find((p) => p.points[0][0] === school.top[0] && p.points[0][1] === school.top[1] && p.points.at(-1)[0] === school.bottom[0]);
  let [x, z] = school.top;
  let i = 1;
  cls.start(x, z, full);
  while (cls.secs < 600 && !cls.arrived(x, z) && !cls.abandoned) {
    const far = cls.pupils.some((p) => Math.hypot(p.x - x, p.z - z) > 40);
    const v = i < points.length && !far ? 5 : 0;
    if (v) {
      const [tx, tz] = points[i];
      const d = Math.hypot(tx - x, tz - z);
      const step = Math.min(d, v * DT);
      if (d) (x += ((tx - x) / d) * step), (z += ((tz - z) / d) * step);
      if (d <= v * DT) i++;
    }
    cls.step(DT, x, z, v, true, false);
  }
  return { cls, done: cls.arrived(x, z) };
};
ok(M.fullOfSoup(THURSDAY, 13) && !M.fullOfSoup(THURSDAY, 10) && !M.fullOfSoup(FRIDAY, 13), "the ski class is full after lunch on Thursday");
for (const school of M.L.findSchools(lifts, pistes)) {
  const usual = lesson(school, false);
  const full = lesson(school, true);
  const pay = M.L.settleLesson(school.length, full.cls.secs, full.cls.falls);
  ok(
    full.done && full.cls.secs > usual.cls.secs * 1.15,
    `${school.length} m slope: slower after soup (${usual.cls.secs.toFixed(0)} s, then ${full.cls.secs.toFixed(0)} s)`,
  );
  ok(!pay.late && pay.tip > 0, `${school.length} m slope: and still in time for the tip`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
