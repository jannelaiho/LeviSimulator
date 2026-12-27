import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { readVillage } = await import("./helpers/village.mjs");
const M = await bundleWorld(`
export { seasonAt } from "./src/season/calendar.ts";
export { seasonFrame } from "./src/season/index.ts";
export { dayPlan } from "./src/events/schedule.ts";
export * from "./src/kokko/rules.ts";
export { Kokko } from "./src/kokko/kokko.late.feature.ts";
export { Pile } from "./src/kokko/pile.ts";
export { heatAt } from "./src/world/heat.ts";
export { linesOfTheDay, mammiServed } from "./src/mammi/rules.ts";
export { wx } from "./src/weather/state.ts";
export { styleMenu } from "./src/sim/items.ts";
export { tuikkuMenu } from "./src/interiors/tuikku.ts";
export { counterChoices, COUNTER_GROUPS, COUNTER_REST } from "./src/ui/counterChoices.ts";
export { layoutChoices } from "./src/ui/choiceLayout.ts";
export { newState } from "./src/sim/state.ts";
export { applyCommand } from "./src/sim/commands.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const at = (mo, d, y = 2027) => M.seasonAt(Date.UTC(y, mo - 1, d, 10));
const days = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => at(3, from + i));
ok(
  days(20, 31)
    .map((q) => (q.holySaturday ? q.day : ""))
    .join("") === "27",
  "Holy Saturday is the day before Easter Sunday and no other",
);
ok(at(3, 31, 2029).holySaturday && at(4, 24, 2038).holySaturday, "also at the end of March and in the latest Easter there is");

const extrasOnMenu = ["hunt:sell", "crime:shift"].map((id) => ({ kind: "action", id, label: id }));
const LUNCH = ["lappish", "restaurant", "cafe", "kiosk"];
const first = (style, day, hour) => {
  M.wx.season = day;
  return M.styleMenu(style, hour)[0].id;
};
for (const style of ["lappish", "cafe", "kiosk"]) {
  ok(
    [26, 27, 28, 29].every((d) => [2, 12, 20, undefined].every((h) => first(style, at(3, d), h) === "mammi")),
    `${style}: mämmi is first on the list all Easter`,
  );
  ok(
    [21, 24, 30].every((d) => first(style, at(3, d), 12) !== "mammi"),
    `${style}: and not on Palm Sunday, before or after`,
  );
  M.wx.season = at(3, 28);
  const menu = M.styleMenu(style, 12);
  ok(menu.filter((e) => e.id === "mammi").length === 1 && menu.every((e) => e.id !== "hernekeitto"), `${style}: once, and without the Thursday soup`);
  const choices = M.counterChoices([...menu, ...extrasOnMenu], 100, () => 1);
  const top = M.layoutChoices(choices, M.COUNTER_GROUPS, M.COUNTER_REST)?.[0];
  ok(top?.kind === "item" && choices[top.item].id === "mammi", `${style}: it is the first choice at the counter`);
}
ok(first("cafe", at(3, 25), 12) === "hernekeitto", "the Thursday before Easter keeps its pea soup");
M.wx.season = at(3, 28);
ok(
  ["asian", "pub"].every((q) => !LUNCH.includes(q) && M.styleMenu(q, 12)[0].id !== "mammi"),
  "the ramen place and the pub keep to their own",
);
const tuikku = M.tuikkuMenu("counter", () => 0, 12);
ok(tuikku.items[0].id === "mammi" && /Mämmi/.test(tuikku.line), "the fell-top self-service has it, and says so");
ok(
  M.tuikkuMenu("bar", () => 0, 12).items.every((e) => e.id !== "mammi"),
  "its bar does not",
);
M.wx.season = at(3, 30);
ok(M.linesOfTheDay(at(3, 30), 12) === null && M.tuikkuMenu("counter", () => 0, 12).items[0].id !== "mammi", "after Easter the counters are as before");
const diner = M.newState(0, 0, 5);
diner.player.mode = "inside";
M.applyCommand(diner, { type: "buy", item: "mammi" }, { interior: () => null, features: { venues: [] }, heightAt: () => 0 });
ok(diner.stats.money === 2500 - 8, "a box of it costs €8");

const r = await readVillage();
const plansOn = (mo, d, y = 2027) => {
  M.seasonFrame(Date.UTC(y, mo - 1, d, 10), 1);
  return Array.from({ length: 40 }, (_, i) => M.dayPlan(i + 2, r.places));
};
const fires = (p) => p.filter((h) => h.kind === "kokko");
ok(
  [24, 26, 28].every((d) => plansOn(3, d).every((p) => !fires(p).length)),
  "no fire on the other days",
);
const late = fires(plansOn(4, 24, 2038)[0])[0];
ok((late.start % 1440) / 60 > 21, "in a late Easter it waits for the dark");
const plans = plansOn(3, 27);
ok(
  plans.every((p) => fires(p).length === 1),
  "one bonfire on every game day of Holy Saturday",
);
const fire = fires(plans[0])[0];
ok(fire.start % 1440 === 1200 && fire.end - fire.start === 180, "from 20:00 to 23:00");
const CLEAR_M = 40;
const clash = plans.flat().filter((h) => h.kind !== "kokko" && h.start < fire.end && h.end > fire.start && Math.hypot(h.x - fire.x, h.z - fire.z) < CLEAR_M);
ok(!clash.length, "nothing else happens there then");

const W = r.world;
const spots = M.ring(fire, M.PEOPLE.high);
const free = (p, m) => !W.collide({ x: p.x, y: W.heightAt(p.x, p.z), z: p.z }, m) && !W.isOnRoad(p.x, p.z) && !W.pisteAt(p.x, p.z);
ok(free(fire, 3) && spots.every((p) => free(p, 0.5)), "the fire and the people round it stand on open ground, off roads and pistes");
ok(
  spots.every((p, i) => Math.hypot(p.x - fire.x, p.z - fire.z) > M.PILE_R + 1.5 && spots.every((q, k) => k <= i || Math.hypot(p.x - q.x, p.z - q.z) > 0.9)),
  "nobody stands in the fire or in somebody else",
);
ok(
  W.features.buildings.every((b) => !b.outline || b.outline.every(([x, z]) => Math.hypot(x - fire.x, z - fire.z) > 25)),
  "and no house is within 25 metres",
);

const burn = { heat: 0, burnt: 0 };
const START = 1200;
const heat = (min) => M.burnAt((START + min) % 1440, START, burn).heat;
ok(heat(-60) === 0 && heat(5) === 0 && heat(15) > 0 && heat(60) === 1, "it is lit ten minutes in and then grows");
ok(heat(175) < 0.4 && heat(300) < heat(175) && heat(300) > 0 && burn.burnt === 1, "it sinks towards the end and glows into the night");
ok(heat(8 * 60 + 1) === 0 && burn.burnt === 0, "in the morning a new pile stands there");
let jump = 0;
for (let t = 0; t < 8 * 60 - 1; t++) jump = Math.max(jump, Math.abs(heat(t + 1) - heat(t)));
ok(jump < 0.1, "without a jump on the way");

const pile = new M.Pile(() => 0);
const tris = pile.group.children.reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3, 0);
ok(tris < 3000 && pile.group.children.length === 4, `the fire costs ${tris} triangles in 4 draws`);
pile.dispose();

const said = [];
const toasts = [];
const lights = [];
const extras = [];
let running = null;
const sky = { hemi: { color: {}, groundColor: {}, intensity: 1 }, dir: { color: {}, position: {}, intensity: 1 } };
const ctx = {
  scene: { add() {}, remove() {} },
  world: { heightAt: W.heightAt, addLight: (l) => lights.push(l), sky },
  gfx: { night: 1 },
  renderer: { domElement: { height: 720 } },
  npcs: { extras, bubbles: { say: (t, _at, o) => said.push(`${o.who}: ${t}`) } },
  toast: (t) => toasts.push(t),
  get: () => ({ rules: { active: () => running } }),
};
const kokko = new M.Kokko(ctx);
const player = (x, z, minute) => ({ time: 1440 + minute, interior: null, player: { x, z, y: 0, yaw: 0, mode: "walk" }, stats: { energy: 50, fun: 10 } });
const far = fire.x + 500;
const step = (s, n = 1) => {
  for (let i = 0; i < n; i++) {
    kokko.update(0.1, s);
    if (kokko.near) kokko.here = true;
  }
};
const warmth = () => M.heatAt(fire.x + 4, fire.z, 21).heat;
const solid = () => M.collideDyn({ x: fire.x + 1, z: fire.z }, 0.4);
step(player(far, fire.z, 1100));
ok(kokko.pile && solid() && warmth() === 0 && lights.length === 1 && lights[0].y < -1000, "by day a cold pile stands there: solid, no warmth, no light");
running = fire;
const guest = player(fire.x, fire.z + 3.5, 1205);
step(guest, 3);
ok(!kokko.canEat(guest) && said.length === 1 && said[0].startsWith("Villager"), "before it is lit there is no sausage, only talk");
guest.time = 1440 + 1290;
step(guest);
ok(warmth() > 0.5 && lights[0].y > 0 && lights[0].intensity > 20, "once lit it warms and lights the snow");
ok(kokko.canEat(guest) && kokko.eat(guest) && guest.stats.energy === 60 && toasts.length === 1, "a sausage from the fire");
ok(!kokko.canEat(guest) && !kokko.eat(guest), "one each");
step(player(fire.x, fire.z + 3.5, 1290));
ok(kokko.canEat(player(fire.x, fire.z + 3.5, 1290)), "another character gets one too");
ok(!kokko.canEat(player(fire.x, fire.z + 6, 1290)), "but not from further away");
M.seasonFrame(Date.UTC(2027, 2, 28, 10), 1);
running = null;
step(guest);
ok(kokko.pile, "at midnight it does not vanish beside somebody");
step(player(far, fire.z, 60));
ok(!kokko.pile && !solid() && warmth() === 0 && lights[0].y < -1000, "it is cleared away once nobody is near");
M.seasonFrame(Date.UTC(2027, 2, 27, 10), 1);
step(player(far, fire.z, 1290));
ok(kokko.pile && lights.length === 1 && warmth() > 0.5, "and built again next time with the same lamp");
const beside = (minute) => player(fire.x, fire.z + 5, minute);
const lit = () => kokko.burn.heat > 0;
const night = beside(230);
running = null;
step(night);
ok(lit() && kokko.burn.burnt === 1, "embers glow late at night");
night.time = 1440 + 245;
step(night, 5);
ok(lit() && kokko.burn.burnt === 1, "at four in the morning the heap stays as it is while somebody watches");
step(night, 250);
ok(!lit() && kokko.burn.burnt === 1, "and goes cold slowly");
kokko.unwatched = true;
step(night);
ok(kokko.pile && kokko.burn.burnt === 0, "behind the back it is a new pile");
kokko.unwatched = false;
running = fire;
const stays = beside(1290);
step(stays, 30);
ok(lit() && kokko.embers.points.visible, "it burns again the next evening, with sparks");
running = null;
M.seasonFrame(Date.UTC(2027, 2, 28, 10), 1);
stays.time = 1440 + 1300;
step(stays);
ok(lit(), "a fire that burns when the date changes burns on");
stays.time = 1440 + 1439;
step(stays);
stays.time = 2880 + 1290;
step(stays, 300);
ok(kokko.pile && !lit() && warmth() === 0 && lights[0].y < -1000, "but is not lit again on Easter Sunday beside somebody who never left");
const relit = [];
for (let minute = 0; minute < 1440; minute += 5) {
  stays.time = 4320 + minute;
  step(stays);
  if (lit()) relit.push(minute);
}
ok(kokko.pile && !relit.length, `nor at any other hour of the next day ${relit}`);
kokko.unwatched = true;
step(stays);
ok(!kokko.pile, "and is gone once they look away");
kokko.unwatched = false;
M.seasonFrame(Date.UTC(2027, 2, 27, 10), 1);
step(beside(1100));
M.seasonFrame(Date.UTC(2027, 2, 28, 10), 1);
step(beside(1290), 3);
ok(kokko.pile && !lit(), "a pile that was never lit is not lit after the day either");
M.seasonFrame(Date.UTC(2027, 2, 27, 10), 1);
step(beside(1290), 30);
M.seasonFrame(Date.UTC(2027, 2, 28, 10), 1);
step({ ...beside(1291), interior: { id: "v4" } });
ok(!kokko.pile && !kokko.embers.points.visible, "no spark is left hanging when the player goes indoors");
M.seasonFrame(Date.UTC(2027, 2, 26, 10), 1);
const early = new M.Kokko(ctx);
const waits = player(fire.x, fire.z + 5, 600);
early.update(0.1, waits);
ok(!early.pile, "no pile on Good Friday");
M.seasonFrame(Date.UTC(2027, 2, 27, 10), 1);
early.update(0.1, waits);
ok(early.pile && early.burn.heat === 0 && early.burn.burnt === 0, "when the date changes to Saturday a new pile stands there, not a burnt one");
early.dispose();
kokko.dispose();
ok(!extras.length && !solid(), "nothing is left behind");

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
