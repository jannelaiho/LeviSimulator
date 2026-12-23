import fs from "node:fs";
import { placeHtml } from "../placePage.ts";

const p = JSON.parse(fs.readFileSync(new URL("../../places/levi/place.json", import.meta.url), "utf8"));
const fail = (m) => {
  console.error("FAIL place:", m);
  process.exit(1);
};
// changing these values changes saves, rooms and rebuilt world data
if (p.id !== "levi") fail("id");
if (p.timeZone !== "Europe/Helsinki") fail("time zone");
if (p.world !== "world") fail("world folder: Levi keeps /world/");
if (p.defaultRoom !== "sirkka-1") fail("default room");
const a = p.area;
if (a.e0 !== 405800 || a.e1 !== 412200 || a.n0 !== 7517800 || a.n1 !== 7524200) fail("area");
if (a.playSize !== 5400 || a.heightGrid !== 1025) fail("play size or height grid");
if (p.climate.longitude !== 24.8 || p.climate.zoneMeridian !== 30) fail("solar longitude or zone meridian");
if (p.climate.snow !== true) fail("Levi has a snow climate");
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
const venues = JSON.parse(fs.readFileSync(new URL("../../places/levi/venues.json", import.meta.url), "utf8"));
const venueIds = new Map(world.venues.map((v) => [v.id, v]));
const owner = new Map();
for (const [id, tags] of Object.entries(venues.tags)) {
  if (!venueIds.has(id)) fail(`venue tag list names ${id}, which is not in features.json`);
  for (const t of tags) {
    if (!t.startsWith("concept:") && owner.has(t) && owner.get(t) !== id) fail(`venue tag ${t} is on ${owner.get(t)} and ${id}`);
    owner.set(t, id);
  }
}
for (const [tag, name] of [
  ["tuikku", "Tuikkuu"],
  ["arena", "Hullu Porsas Areena"],
  ["fallbackBar", "Hullu Porsas"],
]) {
  if (venueIds.get(owner.get(tag))?.name !== name) fail(`venue tag ${tag} is not on ${name}`);
}
for (const tag of ["playerHotel", "meet:poro", "meet:panodraama", "meet:k6", "meet:sirkkatahti"]) {
  if (venueIds.get(owner.get(tag))?.kind !== "hotel") fail(`venue tag ${tag} is not on a hotel`);
}
const roadNames = new Set(world.roads.map((r) => r.name));
for (const n of [...venues.streets.wide, venues.streets.square]) if (!roadNames.has(n)) fail(`street ${n} is not in features.json`);

const page = '<head><title>x</title><meta name="description" content="Skis &amp; bars." /></head>';
const html = placeHtml(page, { title: "A & B", url: "https://example.test" });
if (!(html.includes("<title>A &amp; B</title>") && html.includes('property="og:title" content="A &amp; B"'))) fail("link preview tags");
if (!html.includes('property="og:description" content="Skis &amp; bars."')) fail("link preview tags");
if (!html.includes('property="og:image" content="https://example.test/share.jpg"')) fail("link preview tags");
if (!!placeHtml(page, { title: "A" }).includes("og:")) fail("link preview tags");
console.log("place unit ok");

for (const name of ["signs", "webcams"]) JSON.parse(fs.readFileSync(new URL(`../../places/levi/${name}.json`, import.meta.url), "utf8"));
if (p.shortName !== "Levi") fail("short name");

const wrangler = fs.readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
if (!wrangler.includes(`"name": "${p.workerName}"`)) fail("levi workerName differs from wrangler.jsonc name");
