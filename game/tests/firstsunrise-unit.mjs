import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { readVillage } = await import("./helpers/village.mjs");
const M = await bundleWorld(`
export * from "./src/season/firstSunrise.ts";
export { seasonAt } from "./src/season/calendar.ts";
export { season, seasonFrame } from "./src/season/index.ts";
export { dayPlan } from "./src/events/schedule.ts";
export { eventOfDay, forecastLine } from "./src/weather/events.ts";
export { skylineSlope } from "./src/world/skyline.ts";
export { Sky } from "./src/world/sky.ts";
export { weather } from "./src/render/weather.ts";
export { wx, wxFrame } from "./src/weather/runtime.ts";
export { newState } from "./src/sim/state.ts";
export { applyCrimeCommand } from "./src/sim/crime.ts";
export { wantedOf } from "./src/sim/wanted.ts";
export * from "./src/firstSunrise/rules.ts";
export { FirstSunrise } from "./src/firstSunrise/firstSunrise.feature.ts";
export { SUN_DISC } from "./src/render/atmosphere.ts";
export { pointAnchor } from "./src/place/anchors.ts";
export { doneEncounters } from "./src/events/done.ts";
export { quality } from "./src/render/quality.ts";
export { TIME_SCALE } from "./src/sim/timeScale.ts";
export { Vector3, Scene, PerspectiveCamera } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const helsinki = (y, mo, d, h = 12, mi = 0) => Date.UTC(y, mo - 1, d, h - 2, mi);
const days = [];
for (let t = helsinki(2026, 7, 1); t < helsinki(2028, 7, 1); t += 86400_000) if (M.seasonAt(t).firstSunrise) days.push(M.seasonAt(t).dateKey);
ok(days.join() === "2027-01-01,2028-01-01", `the sun comes back once a winter, on New Year's Day (${days})`);
ok(M.seasonAt(helsinki(2027, 1, 1, 0)).firstSunrise && !M.seasonAt(helsinki(2026, 12, 31, 23, 59)).firstSunrise, "from midnight in Finland");

const newYear = M.seasonAt(helsinki(2027, 1, 1));
const { sun } = newYear;
const upFor = (M.sunSets(sun) - M.sunRises(sun)) * 60;
ok(upFor > 18 && upFor < 28, `it is up for about twenty minutes (${upFor.toFixed(1)})`);
ok(M.sunEdge(sun.noon, sun.noon, sun.half) === 1 && M.sunEdge(M.sunRises(sun), sun.noon, sun.half) < 1e-9, "highest at noon, gone at the ends");
ok(
  M.sunEdge(12, 12, 0) === 0 && M.sunEdge(12, 12, 4) === 0 && M.lowSunShare(0) === 0 && M.lowSunShare(4) === 0,
  "nothing in the polar night, and longer days keep their own sun",
);
ok(
  M.clearSkies(9) === 0 && M.clearSkies(M.START_H) === 1 && M.clearSkies(13) === 1 && M.clearSkies(15) === 0,
  "the sky clears before the climb and until the sun has set",
);

const r = await readVillage();
const plansOn = (y, mo, d) => {
  M.seasonFrame(helsinki(y, mo, d), 1);
  return Array.from({ length: 120 }, (_, i) => M.dayPlan(i + 2, r.places));
};
const count = (plans, kind) => plans.flat().filter((h) => h.kind === kind).length;
const before = plansOn(2026, 12, 31);
const usualWeather = Array.from({ length: 200 }, (_, i) => M.eventOfDay(i + 2, "nye")?.kind);
const plans = plansOn(2027, 1, 1);
ok(
  count(before, "sunrise") === 0 && plans.every((p) => p.filter((h) => h.kind === "sunrise").length === 1),
  "every game day of 1 January has it, the 31st does not",
);
ok(
  ["storm", "whiteout"].every((k) => count(before, k) > 0 && count(plans, k) === 0),
  "no storm hides the fell",
);
const climb = plans[0].find((h) => h.kind === "sunrise");
ok(climb.announce < climb.start && climb.start / 60 < M.sunRises(sun) + 24 * 2 && !climb.surprise, "it is told in advance");
const todayWeather = Array.from({ length: 200 }, (_, i) => M.eventOfDay(i + 2, "nye")?.kind);
ok(
  usualWeather.includes("blizzard") && usualWeather.includes("bluebird") && todayWeather.every((k) => !k || k === "cold"),
  "no blizzard, and no bluebird sun ahead of the real one",
);
ok(M.forecastLine(5, "nye").includes("12:1"), `the forecast says when (${M.forecastLine(5, "nye")})`);

const W = r.world;
const hit = (x, z, d) => W.collide(new M.Vector3(x, W.heightAt(x, z), z), d);
const view = M.pointAnchor("sunrise.view");
const spots = M.viewSpots(view, 17, (x, z) => !hit(x, z, 0.6));
ok(spots.length === 17, "room for everybody on the top");
const way = ["sunrise.door", "sunrise.path", "sunrise.turn"].map((n) => M.pointAnchor(n));
const crowd = M.climbers(spots, way, M.sunRises(sun) * 60, M.sunSets(sun) * 60);
const step = M.newStep();
let clear = true;
let steady = true;
let last = null;
for (const c of crowd)
  for (let m = c.leaves; m < c.leaves + M.walkMinutes(c.route.total); m += 0.25) {
    const at = M.whereIs(c, m, step);
    if (hit(at.x, at.z, 0.35)) clear = false;
    if (last?.c === c && Math.hypot(at.x - last.x, at.z - last.z) > 1) steady = false;
    last = { c, x: at.x, z: at.z };
  }
ok(clear, "the way up from the café goes through nothing");
ok(steady, "nobody jumps on the way");
const at = (h) => crowd.map((c) => M.whereIs(c, h * 60, M.newStep()).walk);
ok(
  at(M.START_H - 0.01).every((w) => w === M.WALK.absent),
  "nobody is there before it starts",
);
ok(at(M.sunRises(sun)).every((w) => w === M.WALK.there) && at(M.sunSets(sun)).every((w) => w === M.WALK.there), "everybody is in place while the sun is up");
ok(
  at(M.END_H).every((w) => w === M.WALK.absent),
  "everybody is back indoors at the end",
);
ok(
  crowd[0].leaves === Math.min(...crowd.map((c) => c.leaves)) && crowd[0].returns === Math.max(...crowd.map((c) => c.returns)),
  "the coffee is first up and last down",
);

const sky = new M.Sky(new M.Scene());
const light = (hour, y, cloud = 0) => {
  sky.group.position.set(view.x, y, view.z);
  Object.assign(M.weather, { cloud, snow: 0, daylight: 0, sunNoon: sun.noon, sunHalf: sun.half, sunElev: sun.maxElev, wxKind: null, wxK: 0 });
  sky.setTimeOfDay(hour);
  return { sun: M.SUN_DISC.amount, light: sky.dir.intensity };
};
const top = W.heightAt(view.x, view.z) + 2;
const noon = light(sun.noon, top);
ok(noon.sun > 0.95, "at noon the sun shows from the top");
ok(light(sun.noon, W.heightAt(...r.places.square) + 2).sun === 0, "and not from the village");
ok(light(sun.noon - 0.5, top).sun === 0 && light(sun.noon + 0.5, top).sun === 0, "half an hour earlier or later there is none");
ok(noon.light > light(sun.noon - 0.5, top).light * 1.3, "it lights the snow");
const cover = (hour, cloud) => {
  light(hour, top, cloud);
  return sky.domeMat.uniforms.uCover.value;
};
ok(
  cover(sun.noon, 0) === 0 && Math.abs(cover(sun.noon, 1) - cover(sun.noon - 3, 1)) < 0.01,
  "a clear sky is empty for the sun, an overcast one keeps its clouds",
);
let biggest = 0;
let prev = light(M.sunRises(sun) - 0.02, top).light;
for (let h = M.sunRises(sun) - 0.02; h < M.sunSets(sun) + 0.02; h += 1 / 3600) {
  const now = light(h, top).light;
  biggest = Math.max(biggest, Math.abs(now - prev));
  prev = now;
}
ok(biggest < 0.15, `the light comes and goes without a jump (${biggest.toFixed(3)})`);
const square = W.heightAt(...r.places.square) + 2;
const onDay = (n, y, hoursFromNoon = 0) => {
  const { sun: day, daylight, dateKey } = M.seasonAt(helsinki(2027, 1, n));
  sky.group.position.set(view.x, y, view.z);
  const set = { cloud: 0, snow: 0, daylight: daylight * 1.6, sunNoon: day.noon, sunHalf: day.half, sunElev: day.maxElev, wxKind: null, wxK: 0 };
  Object.assign(M.weather, set);
  sky.setTimeOfDay(day.noon + hoursFromNoon);
  const u = sky.domeMat.uniforms;
  const dir = u.uSunDir.value;
  return { dateKey, half: day.half, disc: u.uSunAmt.value, height: dir.y / Math.hypot(dir.x, dir.z), light: sky.dir.intensity };
};
const winter = (y) => Array.from({ length: 59 }, (_, i) => onDay(i + 1, y));
const fell = winter(top);
const january = fell.slice(0, 31);
const least = Math.min(...january.map((d) => d.disc));
ok(least > 0.5, `the noon sun shows from the top on every day of January (${least.toFixed(2)})`);
ok(
  fell.every((d, i) => i === 0 || d.height > fell[i - 1].height),
  "and stands higher every day",
);
const jump = (days, key) => Math.max(...days.map((d, i) => (i ? Math.abs(d[key] - days[i - 1][key]) : 0)));
for (const [where, days] of [
  ["on the fell", fell],
  ["in the village", winter(square)],
])
  ok(
    jump(days, "disc") < 0.25 && jump(days, "light") < 0.35,
    `no big step from one day to the next ${where} (${jump(days, "disc").toFixed(2)}, ${jump(days, "light").toFixed(2)})`,
  );
ok(
  january.every((d, i) => onDay(i + 1, top, d.half + 0.05).disc < 0.01 && onDay(i + 1, top, -d.half - 0.05).disc < 0.01),
  "it is down outside its hours",
);
let artClear = 0;
sky.artOnSky = (a) => {
  artClear = a.sunClear;
};
const clearness = (n, cloud, y = top) => {
  const { sun: day, daylight } = M.seasonAt(helsinki(2027, 1, n));
  sky.group.position.set(view.x, y, view.z);
  Object.assign(M.weather, { cloud, daylight: daylight * 1.6 * (1 - 0.55 * cloud), sunNoon: day.noon, sunHalf: day.half, sunElev: day.maxElev });
  sky.setTimeOfDay(day.noon);
  return artClear;
};
ok(
  [5, 9, 15, 25, 50].every((n) => clearness(n, 0) > 0.9 && clearness(n, 0.8) < 0.1),
  "a style that draws its own sun shows it in the clear and hides it behind cloud",
);
const drawn = Array.from({ length: 45 }, (_, i) => clearness(i + 8, 0, square));
ok(drawn[0] < 0.01 && drawn.at(-1) > 0.9 && drawn.every((c, i) => !i || c - drawn[i - 1] < 0.25), "and lets it reach the village little by little");
sky.artOnSky = null;
const coverOn = (cloud) => {
  onDay(15, top);
  M.weather.cloud = cloud;
  sky.setTimeOfDay(12.5);
  return sky.domeMat.uniforms.uCover.value;
};
ok(coverOn(0) < 0.05 && coverOn(0.4) > 0.4, "light cloud stays in the sky at noon");
let flicker = 0;
for (const n of [9, 14, 20, 27]) {
  let was = null;
  for (let h = -3; h <= 3; h += 1 / 720) {
    const is = onDay(n, top, h);
    if (was)
      flicker = Math.max(flicker, Math.abs(is.light - was.light), Math.abs(is.disc - was.disc), is.disc > 0.05 ? 20 * Math.abs(is.height - was.height) : 0);
    was = is;
  }
}
ok(flicker < 0.1, `no jump in the light, the disc or its place during a January day (${flicker.toFixed(3)})`);
const ridge = M.skylineSlope(view.x, top, view.z, 0, 1);
ok(ridge > -0.05 && ridge < 0.05, `the southern fells stand near eye level (${ridge.toFixed(4)})`);

M.seasonFrame(helsinki(2027, 1, 1), 1);
const s = M.newState(view.x, view.z, 7);
const toasts = [];
let happening = { ...climb, id: "2:sunrise:0" };
const things = [];
const camera = new M.PerspectiveCamera(60, 16 / 9, 0.1, 5000);
const ctx = {
  get: () => ({ rules: { active: () => happening } }),
  npcs: { extras: [], bubbles: { say() {} } },
  world: W,
  scene: { add: (o) => things.push(o), remove: (o) => things.splice(things.indexOf(o), 1) },
  camera,
  toast: (t) => toasts.push(t),
};
const f = new M.FirstSunrise(ctx);
s.time = 1440 + sun.noon * 60;
s.player.mode = "walk";
light(sun.noon, top);
f.update(0.1, s);
ok(!s.sunExcuse, "one glance is not enough");
for (let i = 0; i < 40; i++) f.update(0.1, s);
ok(
  s.sunExcuse === true && s.deeds.sunrise === 1 && toasts.length === 1 && M.doneEncounters.has(happening.id),
  "standing there gives the note and counts as a deed",
);
for (let i = 0; i < 80; i++) f.update(0.1, s);
ok(s.deeds.sunrise === 1 && toasts.length === 1, "once");
const other = M.newState(view.x, view.z, 8);
other.time = s.time;
other.player.mode = "walk";
for (let i = 0; i < 40; i++) f.update(0.1, other);
ok(other.sunExcuse === true && toasts.length === 2, "another character sees it for themselves");
const reloaded = JSON.parse(JSON.stringify(s));
for (let i = 0; i < 40; i++) f.update(0.1, reloaded);
ok(toasts.length === 2 && reloaded.deeds.sunrise === 1, "a reload does not give a second note");
happening = { ...happening, id: "624001:sunrise:0" };
reloaded.time += 1;
for (let i = 0; i < 40; i++) f.update(0.1, reloaded);
ok(toasts.length === 2 && M.doneEncounters.has(happening.id), "nor does the shared clock giving the same sunrise another id");
const over = happening;
happening = null;
reloaded.time += 1;
f.update(0.1, reloaded);
const late = M.newState(view.x, view.z, 9);
late.time = s.time;
late.player.mode = "walk";
f.update(0.1, late);
happening = over;
late.time += 1;
for (let i = 0; i < 40; i++) f.update(0.1, late);
ok(late.sunExcuse === true && toasts.length === 3, "nor does a sunrise someone else has seen out count for a new character");
camera.position.set(view.x, top, view.z);
camera.lookAt(view.x, top, view.z + 10);
ok(f.sunInPicture(), "a photo to the south has the sun in it");
camera.lookAt(view.x, top, view.z - 10);
ok(!f.sunInPicture(), "a photo to the north does not");
s.player.x = f.fireAt.x + 1;
s.player.z = f.fireAt.z;
s.stats.energy = 50;
s.coat = { chill: 60 };
ok(f.canDrink(s) && f.drink(s) && s.stats.energy === 60 && s.coat.chill === 20, "the coffee warms");
ok(!f.canDrink(s) && !f.drink(s), "one cup each");
happening = null;
s.time += 200;
f.update(0.1, s);
ok(things.length === 0, "the fire and the kick sled are gone afterwards");

const gathering = (tier) => {
  M.quality.tier = tier;
  happening = { ...climb, id: `${tier}:sunrise:0` };
  const lines = [];
  const g = new M.FirstSunrise({ ...ctx, npcs: { extras: [], bubbles: { say: (text) => lines.push(text) } } });
  const watcher = M.newState(view.x, view.z, 10);
  watcher.player.mode = "walk";
  watcher.time = 1440 + M.sunRises(sun) * 60 - M.TIME_SCALE * 5;
  const people = () => new Map([...g.actors.map].map(([key, a]) => [key, `${a.x.toFixed(2)},${a.z.toFixed(2)}`]));
  const run = (seconds) => {
    for (let i = 0; i < seconds * 30; i++) {
      watcher.time += M.TIME_SCALE / 30;
      g.update(1 / 30, watcher);
    }
  };
  run(4);
  const before = lines.length;
  run(3);
  const atTheEdge = lines.length - before;
  watcher.time = 1440 + 11 * 60 + 30;
  run(1);
  return { atTheEdge, climbing: people() };
};
const low = gathering("low");
const high = gathering("high");
ok(low.atTheEdge === 1 && high.atTheEdge === 1, `one of them speaks when the edge comes up, not everybody at once (${low.atTheEdge}, ${high.atTheEdge})`);
ok(
  low.climbing.size > 0 && low.climbing.size < high.climbing.size && [...low.climbing].every(([key, at]) => high.climbing.get(key) === at),
  "friends on low and high graphics see the same people at the same places",
);

const caught = (excuse) => {
  const c = M.newState(0, 0, 3);
  c.stats.money = 500;
  c.sunExcuse = excuse;
  c.brawl = { ...c.brawl, knockdowns: 9 };
  Object.assign(M.wantedOf(c), { phase: "chase", talk: true });
  M.applyCrimeCommand(c, { a: "police", choice: "apologise" }, W);
  return c;
};
ok(caught(undefined).stats.money < 500, "without the note there is a fine");
const excused = caught(true);
ok(excused.stats.money === 500 && !excused.sunExcuse, "the note takes the fine away, and is used up");

console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);
