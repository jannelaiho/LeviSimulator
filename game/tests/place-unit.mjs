import fs from "node:fs";

const p = JSON.parse(fs.readFileSync(new URL("../../places/levi/place.json", import.meta.url), "utf8"));
const fail = (m) => {
  console.error("FAIL place:", m);
  process.exit(1);
};
// changing these values changes saves, rooms and rebuilt world data
if (p.id !== "levi") fail("id");
if (p.timeZone !== "Europe/Helsinki") fail("time zone");
if (p.defaultRoom !== "sirkka-1") fail("default room");
const a = p.area;
if (a.e0 !== 405800 || a.e1 !== 412200 || a.n0 !== 7517800 || a.n1 !== 7524200) fail("area");
if (a.playSize !== 5400 || a.heightGrid !== 1025) fail("play size or height grid");
if (p.climate.longitude !== 24.8 || p.climate.zoneMeridian !== 30) fail("solar longitude or zone meridian");
if (p.core.x !== -1450 || p.core.z !== -1800) fail("village core");
if (/["<>]/.test(p.timeZone)) fail("time zone is injected into the stats page");
new Intl.DateTimeFormat("en-GB", { timeZone: p.timeZone });

const dir = new URL("../../places/levi/anchors/", import.meta.url);
const world = JSON.parse(fs.readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
const ids = new Set(["lifts", "pistes", "roads", "buildings", "venues", "spawns"].flatMap((k) => world[k].map((f) => f.id)));
const loader = fs.readFileSync(new URL("../src/place/anchors.ts", import.meta.url), "utf8");
const seen = new Set();
for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  if (!loader.includes(`places/levi/anchors/${name}"`)) fail(`src/place/anchors.ts does not load anchors/${name}`);
  const file = JSON.parse(fs.readFileSync(new URL(name, dir), "utf8"));
  for (const [key, id] of Object.entries(file.features ?? {})) {
    if (seen.has(key)) fail(`anchor ${key} is defined twice`);
    seen.add(key);
    if (!ids.has(id)) fail(`anchor ${key} names ${id}, which is not in features.json`);
  }
  for (const [key, at] of Object.entries(file.points ?? {})) {
    if (seen.has(key)) fail(`anchor ${key} is defined twice`);
    seen.add(key);
    if (!Array.isArray(at) || at.length !== 2 || !at.every(Number.isFinite)) fail(`anchor ${key} is not an [x, z] pair`);
  }
}
console.log("place unit ok");

for (const name of ["signs", "webcams"]) JSON.parse(fs.readFileSync(new URL(`../../places/levi/${name}.json`, import.meta.url), "utf8"));
if (p.shortName !== "Levi") fail("short name");
