import fs from "node:fs";
import { build } from "./helpers/build.mjs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/maps/mapMath.ts"; export { buildMapData } from "./src/maps/mapData.ts"; export { stopShown } from "./src/bus/stopNames.ts"; export { hotspotsOf, hotspotNear, HOTSPOT_NEAR, settleOn, landingAt, apresVenue } from "./src/sim/hopSpots.ts"; export { takeSpot, clearTakenSpots } from "./src/world/takenSpots.ts";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const {
  screenX,
  screenY,
  worldX,
  worldZ,
  zoomAt,
  glide,
  flickSpeed,
  panBy,
  clampView,
  fitMpp,
  edgeArrow,
  distanceText,
  distanceKey,
  shortCredits,
  uprightAngle,
  LabelBoxes,
  newsSpot,
  NEWS_H,
  pickBand,
  buildMapData,
  stopShown,
  mapNight,
  waitText,
  hotspotsOf,
  hotspotNear,
  HOTSPOT_NEAR,
  settleOn,
  landingAt,
  apresVenue,
  takeSpot,
  clearTakenSpots,
} = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

const v = { cx: 100, cz: -50, mpp: 2, w: 400, h: 300 };
ok(screenX(v, 100) === 200 && screenY(v, -50) === 150, "the view's centre is the middle of the screen");
ok(screenX(v, 120) === 210 && screenY(v, -30) === 160, "east is right and south (+z) is down, at mpp metres per pixel");
ok(near(worldX(v, screenX(v, 37.5)), 37.5) && near(worldZ(v, screenY(v, 812)), 812), "screen to world undoes world to screen");

{
  const z = { ...v };
  const wx = worldX(z, 50),
    wz = worldZ(z, 260);
  zoomAt(z, 0.5, 50, 260, 0.1, 10);
  ok(z.mpp === 1, "zooming in by 2 halves metres per pixel");
  ok(near(screenX(z, wx), 50) && near(screenY(z, wz), 260), "the world point under the cursor stays under it");
  zoomAt(z, 1000, 0, 0, 0.1, 10);
  ok(z.mpp === 10, "zoom is clamped to the widest view");
  zoomAt(z, 1e-6, 0, 0, 0.1, 10);
  ok(z.mpp === 0.1, "and to the closest");
}
{
  const p = { ...v };
  panBy(p, 10, -20);
  ok(p.cx === 80 && p.cz === -10, "a drag moves the map with the finger (the centre the other way)");
}

{
  const now = { ...v };
  const aim = { ...v };
  const wx = worldX(now, 50),
    wz = worldZ(now, 260);
  zoomAt(aim, 1 / 1.6, 50, 260, 0.1, 10);
  let steps = 0,
    off = 0;
  do {
    off = Math.max(off, Math.hypot(screenX(now, wx) - 50, screenY(now, wz) - 260));
    steps++;
  } while (glide(now, aim, 1 / 60, 0.055) && steps < 1000);
  ok(off < 1e-6, `the point zoomed at never leaves the cursor on the way (${off} px)`);
  ok(steps > 6 && steps < 30, `a zoom step takes a moment, not long (${steps} frames of 60 a second)`);
  ok(now.mpp === aim.mpp && now.cx === aim.cx && now.cz === aim.cz, "and ends exactly where it aimed");
}

{
  let speed = 0;
  for (let i = 0; i < 12; i++) speed = flickSpeed(speed, 12, 8);
  ok(speed > 1.3 && speed <= 1.5, `a quick drag is let go with its speed (${speed.toFixed(2)} px/ms)`);
  ok(flickSpeed(speed, 1, 1800) === 0, "a finger that rested first throws nothing with its last twitch");
}

{
  const half = 2700;
  const c = { cx: 99999, cz: -99999, mpp: 1, w: 1000, h: 600 };
  clampView(c, half);
  ok(c.cx < half && c.cx > half - 500 && c.cz > -half && c.cz < -half + 300, `dragged far off, the view keeps the world's edge on screen (${c.cx}, ${c.cz})`);
  const wide = { cx: 900, cz: -300, mpp: fitMpp(5400, 1000, 600) * 1.15, w: 1000, h: 600 };
  clampView(wide, half);
  ok(wide.cx === 0 && wide.cz === 0, "a view wider than the world is centred on it");
  ok(near(fitMpp(5400, 1000, 600), 9), "fitMpp fits the world into the shorter side");
}

{
  const e = { inside: true, x: 0, y: 0, angle: 0 };
  edgeArrow(10, -20, 84, 84, 14, e);
  ok(e.inside && e.x === 10 && e.y === -20, "a target on the map is drawn where it is");
  edgeArrow(0, -500, 84, 84, 14, e);
  ok(!e.inside && near(e.x, 0) && near(e.y, -70) && near(e.angle, 0), "a target due north: arrow on the top edge, pointing up");
  edgeArrow(500, 0, 84, 84, 14, e);
  ok(!e.inside && near(e.x, 70) && near(e.y, 0) && near(e.angle, Math.PI / 2), "due east: right edge, pointing right");
  edgeArrow(-300, 300, 84, 84, 14, e);
  ok(!e.inside && near(e.x, -70) && near(e.y, 70) && near(e.angle, (-3 * Math.PI) / 4), "south-west: the corner, pointing down-left");
  edgeArrow(1000, 250, 200, 100, 10, e);
  ok(!e.inside && near(e.x, 190) && near(e.y, 47.5), "a wide map: the ray meets the side it leaves by");
  ok(Math.abs(e.x) <= 190 + 1e-9 && Math.abs(e.y) <= 90 + 1e-9, "the arrow stays inside the inset border");
}

ok(distanceText(4) === "10 m" && distanceText(344) === "340 m" && distanceText(996) === "1.0 km", "metres in tens, then kilometres");
ok(distanceText(3149) === "3.1 km" && distanceText(12400) === "12 km", "one decimal under 10 km, whole kilometres beyond");
ok(distanceKey(341) === distanceKey(344) && distanceKey(341) !== distanceKey(352), "the text is rebuilt only when what it says changes");

{
  const b = new LabelBoxes(3);
  ok(b.place(0, 0, 10, 10), "the first label is placed");
  ok(!b.place(5, 5, 15, 15), "an overlapping one is dropped");
  ok(b.place(10, 0, 20, 10), "one that only touches is placed");
  b.block(100, 100, 110, 110);
  ok(!b.place(200, 200, 210, 210) && b.count === 3, "no more than the capacity");
  b.reset();
  ok(b.count === 0 && b.place(5, 5, 15, 15), "reset empties it");
  const c = new LabelBoxes(8);
  c.copyFrom(b);
  ok(!c.place(0, 0, 8, 8) && c.place(40, 40, 50, 50), "copyFrom carries the placed boxes over");
}
ok(
  shortCredits(["Heights and photo © Land Office (Virasto), CC BY 4.0", "Map data © Street Folk, ODbL"]) === "© Land Office · © Street Folk",
  "the map's credit line names every source, without the licence",
);
const credited = JSON.parse(fs.readFileSync(`${root}/public/world/meta.json`, "utf8")).attribution;
ok(shortCredits(credited).split(" · ").length === credited.length, "no source of the real map data is left out");
ok(near(uprightAngle(-1, 0), 0) && near(uprightAngle(0, -1), Math.PI / 2) && near(uprightAngle(-1, -1), Math.PI / 4), "text along a line is never upside down");

{
  const boxes = new LabelBoxes(8);
  const at = { x: 0, y: 0 };
  const spots = [];
  for (let i = 0; i < 7; i++) spots.push({ ...newsSpot(boxes, 200, 100, 120, 400, at) });
  ok(spots[0].x > 200 && spots[1].x + 120 < 200, "the name of news goes beside its mark, on the other side when that is taken");
  ok(spots[2].y > 100 && spots[3].y + NEWS_H < 100, "then under it, then over it");
  ok(spots[4].y > spots[2].y && spots[5].y < spots[3].y, "then a line further off, past the player's own arrow");
  ok(spots[6].x === spots[0].x && spots[6].y === spots[0].y, "and with no room left it is drawn all the same");
  const edge = newsSpot(new LabelBoxes(0), 390, 100, 120, 400, at);
  ok(edge.x >= 0 && edge.x + 120 <= 400, "a name at the edge stays in the view");
}

{
  const bands = [0.25, 0.5, 1, 2, 4, 8];
  ok(pickBand(bands, 0.1) === 0, "closer than the finest band: the finest");
  ok(pickBand(bands, 0.9) === 2 && pickBand(bands, 1.6) === 3, "the coarsest band still at least as sharp as the view (with 30 % slack)");
  ok(pickBand(bands, 50) === 5, "zoomed far out: the coarsest");
}

{
  const f = JSON.parse(fs.readFileSync(root + "public/world/features.json", "utf8"));
  const meta = JSON.parse(fs.readFileSync(root + "public/world/meta.json", "utf8"));
  const d = buildMapData(f, meta.size);
  ok(
    d.home && d.home.kind === "home" && d.home.name === "Your hotel" && !/your hotel/i.test(d.home.what),
    `your hotel is found and named plainly (${d.home?.what})`,
  );
  ok(!d.places.some((p) => /your hotel/i.test(p.name)), "your hotel is not also a plain hotel icon");
  const streets = d.labels.filter((l) => l.kind === "street");
  ok(streets.length > 60, `street names to show (${streets.length})`);
  let close = 0;
  for (let i = 0; i < streets.length; i++)
    for (let j = i + 1; j < streets.length; j++)
      if (streets[i].text === streets[j].text && Math.hypot(streets[i].x - streets[j].x, streets[i].z - streets[j].z) < 380) close++;
  ok(close === 0, "the same street name is never repeated within 380 m");
  ok(
    streets.every((l) => l.angle > -Math.PI / 2 - 1e-9 && l.angle <= Math.PI / 2 + 1e-9),
    "street names are upright",
  );
  const pistes = d.labels.filter((l) => l.kind === "piste");
  ok(pistes.length > 20 && pistes.every((l) => /^[\w.-]{1,5}$/.test(l.text) && l.diff), `piste numbers with their difficulty (${pistes.length})`);
  ok(
    d.labels.some((l) => l.kind === "lift" && l.text === "Levi Six") && d.labels.some((l) => l.kind === "area" && l.text === "Levitunturi"),
    "lift and area names",
  );
  const rivers = d.labels.filter((l) => l.kind === "lake");
  ok(
    rivers.some((l) => l.text === "Ounasjoki") && rivers.every((l) => Math.abs(l.x) <= d.half && Math.abs(l.z) <= d.half),
    "a river that runs off the map has its name on the part that is on it",
  );
  let sorted = true;
  for (let i = 1; i < d.labels.length; i++) if (d.labels[i].prio > d.labels[i - 1].prio) sorted = false;
  ok(sorted, "labels are tried in priority order");
  ok(d.places.filter((p) => p.kind === "bus").length === (f.busStops ?? []).length, "every bus stop has an icon");
  // names come from what the game shows, never a raw OpenStreetMap name of a business
  const stops = d.places.filter((p) => p.kind === "bus");
  ok(
    stops.every((p, i) => p.name === stopShown(f.busStops[i].name)),
    "bus stops are named as the ski bus names them (src/bus/stopNames.ts)",
  );
  const renamed = f.busStops.map((b) => b.name).filter((n) => stopShown(n) !== n);
  const shown = [...d.places.map((p) => p.name), ...d.labels.map((l) => l.text), d.home?.name, d.home?.what];
  const raw = renamed.filter((n) => shown.includes(n));
  ok(renamed.length > 0 && raw.length === 0, `no stop's raw business name is drawn (${raw.join(", ") || "none"} of ${renamed.length} renamed)`);
  const venueNames = new Set(f.venues.map((v) => v.name));
  ok(
    d.places.every((p) => (p.kind === "bus" ? true : p.kind === "taxi" ? p.name === "Taxi stand" : venueNames.has(p.name))),
    "every other place is named with the venue's in-game name, or not named from the data at all",
  );
  ok(
    d.shapes.every((s) => s.x0 <= s.x1 && s.z0 <= s.z1 && s.pts.length >= 4),
    "every shape has points and a box",
  );
  ok(d.stations.length === f.lifts.length * 4, "two stations per lift");
}

ok(!mapNight(12) && !mapNight(9) && !mapNight(15), "midwinter: the day palette from about nine to three");
ok(mapNight(8) && mapNight(16) && mapNight(22) && mapNight(2), "midwinter: the night palette before eight and after four");
ok(mapNight(-2) === mapNight(22) && mapNight(36) === mapNight(12), "any hour wraps round the day");
ok(!mapNight(7, 5.6) && !mapNight(17, 5.6) && mapNight(23, 8.6), "spring days keep the day palette longer, but not round the clock");

ok(waitText(120) === "2:00" && waitText(61) === "1:01" && waitText(0.2) === "0:01" && waitText(-3) === "0:00", "a wait reads as m:ss, rounded up");

{
  const f = JSON.parse(fs.readFileSync(root + "public/world/features.json", "utf8"));
  const kept = [];
  const settle = (x, z) => (kept.push([x, z]), [x + 1, z]);
  const club = f.venues.find((v) => /Hissi Apr/.test(v.name));
  const list = hotspotsOf(f, { x: -1440, z: -1780 }, { x: 100, z: 200 }, { x: club.door[0], z: club.door[1], name: club.name }, settle);
  const ids = list.map((h) => h.id);
  ok(list.length >= 6 && list.length <= 22, `a short list: ${list.length} hotspots (${ids.join(", ")})`);
  ok(
    JSON.stringify(ids) ===
      JSON.stringify([
        "hotel",
        "front",
        "summit",
        "gondola",
        "south",
        "west",
        "east",
        "square",
        "xc",
        "apres",
        "glacier",
        "rakka",
        "sixtop",
        "suntop",
        "southpark",
        "slope13",
        "slope7b",
        "slope8",
        "tuikku",
        "worldcup",
      ]),
    "the hotel, the front slope, the summit, the main lift bases, the square, the XC start, the après club, the lift and piste tops, Tuikkuu and the World Cup start, in that order",
  );
  ok(new Set(ids).size === ids.length && list.every((h) => h.name && h.what), "ids are unique and every hotspot has a name and a line for the card");
  const half = 2700;
  ok(
    list.every((h) => Math.abs(h.x) < half && Math.abs(h.z) < half),
    "every hotspot is inside the world",
  );
  const sp = (id) => f.spawns.find((s) => s.id === id);
  ok(list[0].x === sp("village").x + 1 && list[2].z === sp("summit").z, "spawn hotspots start from the spawn points");
  ok(
    kept.length === 20 && list.find((h) => h.id === "apres").name === club.name,
    "every one is put on free ground by the caller, the club under its in-game name",
  );
  ok(!/[A-Z][a-z]+ Poro\b|Zero Point|Levitunturi Hotel/.test(list.map((h) => h.name).join("|")), "no real business name among the hotspots");
  const none = hotspotsOf(f, null, null, null, settle);
  ok(none.length === 17, "with no square, XC start or club, the spawn, slope-top, piste-top, Tuikkuu and World Cup hotspots remain");
  const dropped = hotspotsOf(f, { x: 0, z: 0 }, { x: 0, z: 0 }, null, () => null);
  ok(dropped.length === 0, "a hotspot with no free ground is left out rather than put somewhere solid");
  ok(apresVenue(f)?.name === club.name, "the après venue is the foam-party club, as the happenings use it");

  const W = {
    heightAt: () => 5,
    pisteAt: (x) => (x > 40 ? { id: "p" } : null),
    collide(p, r) {
      if (p.x > -r && p.x < 10 + r && p.z > -r && p.z < 10 + r) {
        p.x = -r - 0.01;
        return true;
      }
      return false;
    },
    collideThin(p, r) {
      if (Math.hypot(p.x - 20, p.z) < r + 0.2) {
        p.x += 1;
        return true;
      }
      return false;
    },
  };
  clearTakenSpots();
  takeSpot(30, 0, 2.5);
  const inside = settleOn(W, 5, 5);
  ok(
    !!inside && !(inside[0] > -0.6 && inside[0] < 10.6 && inside[1] > -0.6 && inside[1] < 10.6),
    `a spot inside a building moves out of it (${inside?.map((v) => v.toFixed(1))})`,
  );
  const pole = settleOn(W, 20, 0);
  ok(!!pole && Math.hypot(pole[0] - 20, pole[1]) >= 0.8, "off a pole");
  const hut = settleOn(W, 30, 0);
  ok(!!hut && Math.hypot(hut[0] - 30, hut[1]) >= 3, "off ground a hut or a decoration took");
  const off = settleOn(W, 41, 0);
  ok(!!off && !W.pisteAt(off[0], off[1]), "off the piste when there is room beside it");
  ok(settleOn({ ...W, collide: (p) => ((p.x += 1), true) }, 100, 100) === null, "nowhere free: no spot");
  clearTakenSpots();
  const land = [0, 0];
  const h = { id: "t", name: "T", what: "", x: -20, z: -20 };
  ok(landingAt(W, h, [{ x: 500, z: 500 }], land)[0] === -20, "no car there: you land on the spot");
  landingAt(W, h, [{ x: -20.5, z: -20 }], land);
  ok(Math.hypot(land[0] + 20.5, land[1] + 20) >= 3.2, `a car parked on it: you land beside it (${land.map((v) => v.toFixed(1))})`);
  ok(hotspotNear(list, list[1].x + 5, list[1].z - 5)?.id === "front", "a tapped place beside a hotspot offers its teleport");
  ok(hotspotNear(list, list[2].x + HOTSPOT_NEAR + 1, list[2].z) === null, `further than ${HOTSPOT_NEAR} m: no teleport`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
