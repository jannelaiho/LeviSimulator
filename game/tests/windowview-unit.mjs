import { readFileSync } from "node:fs";
import path from "node:path";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

installBrowserStubs();
const game = path.resolve(import.meta.dirname, "..");
const out = await build({
  stdin: {
    contents: `
export { buildInterior } from "./src/interiors/build.ts";
export { makeLayout } from "./src/interiors/layout.ts";
export { airportLayout } from "./src/airport/layout.ts";
export { hutLayout } from "./src/hut/layout.ts";
export { cabinLayout } from "./src/cabins/layout.ts";
export { Sky } from "./src/world/sky.ts";
export { OUTSIDE } from "./src/world/outside.ts";
export { snowVisibility, weather } from "./src/render/weather.ts";
export { seasonAt } from "./src/season/calendar.ts";
export { readSky } from "./src/art/kunta/air.ts";
export { clothOutside } from "./src/art/kunta/rooms.ts";
export { power } from "./src/world/power.ts";
export { Scene } from "three";
`,
    resolveDir: game,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
let bad = 0;
const ok = (cond, msg) => {
  if (!cond) bad++;
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
};

const { OUTSIDE } = M;
const bright = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
const sky = new M.Sky(new M.Scene());
function outside(date, hour, { cloud = 0, snow = 0, activity = 0 } = {}) {
  const season = M.seasonAt(Date.parse(`${date}T10:00:00Z`));
  Object.assign(M.weather, {
    cloud,
    snow,
    activity,
    visibility: M.snowVisibility(snow),
    daylight: Math.min(1, season.daylight * 1.6) * (1 - cloud * 0.55),
    sunNoon: season.sun.noon,
    sunHalf: season.sun.half,
    sunElev: season.sun.maxElev,
    dateKey: season.dateKey,
  });
  sky.setTimeOfDay(hour);
  const { x: stars, y: lights, z: lamps, w: haze } = OUTSIDE.air;
  return { sky: bright(OUTSIDE.horizon), snow: bright(OUTSIDE.snow), stars, lights, lamps, haze };
}

const noon = outside("2026-12-23", 12, { activity: 1 });
const dusk = outside("2026-12-23", 15.5, { activity: 1 });
const night = outside("2026-12-23", 22, { activity: 1 });
const spring = outside("2027-03-28", 13.8, { activity: 1 });
const springEvening = outside("2027-03-28", 18, { activity: 1 });
const winterEvening = outside("2026-12-23", 18, { activity: 1 });
ok(noon.sky > dusk.sky && dusk.sky > 1.3 * night.sky, `the sky darkens from noon to night (${[noon, dusk, night].map((v) => v.sky.toFixed(3))})`);
ok(noon.snow > 2 * night.snow, "the snow is light at noon and dark at night");
ok(spring.sky > noon.sky, "a March day is brighter than a midwinter noon");
ok(springEvening.sky > 2 * winterEvening.sky, "at 18 it is still light in March and dark in December");
for (const [name, v] of Object.entries({ "midwinter noon": noon, "March afternoon": spring }))
  ok(v.stars < 0.01 && v.lights < 0.01, `no stars and no northern lights at ${name}`);
ok(night.stars > 0.9 && night.lights > 0.9 && night.lamps > 0.9, "stars, northern lights and village lamps show on a clear night");
ok(outside("2026-12-23", 22).lights === 0, "a clear night without northern lights shows none");
M.power.cut = 1;
const blackout = outside("2026-12-23", 22, { activity: 1 });
M.power.cut = 0;
ok(blackout.lamps === 0 && blackout.stars > 0.9, "a power cut puts out the lamps of the village, not the stars");
const lid = outside("2026-12-23", 22, { cloud: 1, activity: 1 });
ok(lid.stars === 0 && lid.lights === 0, "clouds hide the stars and the northern lights");
ok(outside("2026-12-23", 12, { snow: 0.9, cloud: 1 }).haze > 0.6 && noon.haze === 0, "falling snow hides the fell");

const { venues } = JSON.parse(readFileSync(path.join(game, "public/world/features.json"), "utf8"));
const rooms = [
  ...venues.map(({ id, kind, name }) => M.makeLayout({ id, kind, name, area: 0 })),
  M.airportLayout(),
  M.hutLayout(9, true),
  M.cabinLayout("c1", "Cabin", [], []),
];
const shared = new Set();
for (const lay of rooms) {
  const { root, background } = M.buildInterior(lay);
  const views = [];
  root.traverse((o) => o.name === "interior-view" && views.push(o));
  const windows = lay.props.filter((p) => p.t === "window").length;
  const leaves = 2 * lay.openings.filter((o) => o.exit && o.walk && o.color && !o.swing).length;
  if (views.length !== 1 || views[0].geometry.index.count !== 6 * (windows + leaves))
    ok(false, `${lay.name}: ${views.length} views, not one with ${windows} windows and ${leaves} door panes`);
  for (const v of views) shared.add(v.material);
  if (lay.rooms.some((r) => r.outdoor)) ok(background === OUTSIDE.zenith, `${lay.name}: the yard has the real sky`);
}
ok(rooms.length > 45 && shared.size === 1, `${rooms.length} rooms look out through one material`);

const sauna = M.makeLayout({ ...venues.find((v) => v.kind === "sauna"), area: 0 });
const yard = sauna.rooms.find((r) => r.outdoor);
const built = M.buildInterior(sauna);
const changing = sauna.rooms.find((r) => !r.outdoor);
const facesUp = { indoors: [], snow: [] };
{
  const [pos, nor, grain] = ["position", "normal", "aGrain"].map((n) => built.solid.getAttribute(n));
  for (let i = 0; i < pos.count; i++) {
    if (nor.getY(i) < 0.99 || Math.abs(pos.getY(i)) > 0.01) continue;
    const [x, z] = [pos.getX(i), pos.getZ(i)];
    if (x < yard.x0 - 1) facesUp.snow.push(grain.getW(i));
    else if (x >= changing.x0 && x <= changing.x1 && z >= changing.z0 && z <= changing.z1) facesUp.indoors.push(grain.getW(i));
  }
}
ok(facesUp.snow.length > 0 && facesUp.snow.every((w) => w === 1), "daylight falls on the snow of the sauna yard");
ok(facesUp.indoors.length > 0 && facesUp.indoors.every((w) => w === 0), "no daylight falls on the floor of the changing room");
const plain = M.buildInterior(M.makeLayout({ id: "plain", kind: "bar", name: "Plain", area: 0 })).solid.getAttribute("aGrain");
ok(
  Array.from({ length: plain.count }, (_, i) => plain.getW(i)).every((w) => w === 0),
  "a room without a yard has no daylight in it",
);
const hemi = built.root.children.find((o) => o.isHemisphereLight);
const lightAt = (x, z) => {
  for (const a of built.anims) a({ t: 0, lampT: 0, dt: 0, x, z, beat: 0, bar: 0, songBar: 0, gig: false });
  return { bright: bright(hemi.color) * hemi.intensity, i: hemi.intensity };
};
const [inYard, inside] = [
  [(yard.x0 + yard.x1) / 2, 0],
  [0, 0],
];
outside("2026-12-23", 23);
const roomLight = lightAt(...inside).bright;
ok(
  OUTSIDE.day.value === 0 && lightAt(...inYard).bright === roomLight && hemi.intensity === sauna.hemi.i,
  "at night people in the yard keep the light they had",
);
outside("2027-03-28", 13);
ok(OUTSIDE.day.value === 1 && lightAt(...inYard).bright > 2 * roomLight, "by day they stand in daylight");
ok(lightAt(...inside).bright === roomLight, "indoors the light of the room stays the same by day");

const strip = (date, hour, more) => {
  outside(date, hour, more);
  M.readSky(sky.artSky);
  const dark = 1 - sky.twilight;
  M.clothOutside({ dt: 1, night: dark, outdoor: true });
  M.clothOutside({ dt: 30, night: dark, outdoor: false });
  return { sky: OUTSIDE.horizon.getHex(), snow: bright(OUTSIDE.snow), stars: OUTSIDE.air.x };
};
Object.assign(sky.artSky, { hours: 12 });
const inkNoon = strip("2026-12-23", 12);
Object.assign(sky.artSky, { hours: 22 });
const inkNight = strip("2026-12-23", 22);
ok(inkNoon.sky !== inkNight.sky && inkNoon.snow > 1.5 * inkNight.snow, "Comic strip changes its inks between noon and night");
ok(inkNoon.stars < 0.01 && inkNight.stars > 0.99, "Comic strip has stars at night only");
process.exit(bad ? 1 : 0);
