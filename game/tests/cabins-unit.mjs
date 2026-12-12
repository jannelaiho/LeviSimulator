// Node unit checks for player cabins (src/cabins): renting and buying take the money once, a short wallet buys
// nothing, a rent ends at noon after its last night, decorations are bought once and can be put away, the state
// survives a save, a bad save is cleaned, and the room lays out every decoration with the same id giving the same room.
import { build } from "esbuild";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("..", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "levi-cabins-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export * from "./src/cabins/catalogue.ts";`,
      `export { cabinLayout, CATALOGUE_AT } from "./src/cabins/layout.ts";`,
      `export { makeCollider } from "./src/interiors/layout.ts";`,
      `export { newState, serialize, deserialize, day } from "./src/sim/state.ts";`,
    ].join("\n"),
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
});
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const g = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const fresh = (money = 5000) => {
  const s = g.newState();
  s.stats.money = money;
  return s;
};

{
  const s = fresh();
  ok(g.checkOut(s) === null && !("cabins" in s), "checking for a check-out leaves a save that never touched a cabin alone");
  ok(!g.hasKey(s, "cabin1") && !g.hasAnyKey(s), "a new character holds no cabin key");
  const r = g.rentCabin(s, "cabin1");
  ok(r.ok && s.stats.money === 5000 - g.RENT_PRICE, "renting takes the rent once");
  ok(g.hasKey(s, "cabin1") && g.rents(s, "cabin1") && !g.owns(s, "cabin1"), "a rented cabin opens but is not owned");
  ok(!g.rentCabin(s, "cabin1").ok && s.stats.money === 5000 - g.RENT_PRICE, "renting it again takes nothing");
  const until = s.cabins.rent.until;
  ok(until === (g.day(s) - 1 + g.RENT_NIGHTS) * 1440 + 12 * 60, "the rent ends at noon after the last night");
  s.time = until - 1;
  ok(g.checkOut(s) === null && g.hasKey(s, "cabin1"), "the key is kept until check-out");
  s.time = until;
  ok(!g.hasKey(s, "cabin1"), "the key no longer opens the door at check-out time");
  ok(g.checkOut(s) === "Kelo cabin" && !s.cabins.rent, "check-out hands the key back once, by name");
  ok(
    s.events.some((e) => /Check-out/.test(e.text)),
    "the player is told about the check-out",
  );
}
{
  const s = fresh();
  g.rentCabin(s, "cabin1");
  g.rentCabin(s, "cabin2");
  ok(!g.hasKey(s, "cabin1") && g.hasKey(s, "cabin2"), "a new rent replaces the old key");
}
{
  const s = fresh(100);
  ok(g.rentCabin(s, "cabin1").why === "money" && s.stats.money === 100, "a short wallet rents nothing");
  ok(g.buyCabin(s, "cabin1").why === "money" && s.stats.money === 100, "a short wallet buys nothing");
  ok(g.rentCabin(s, "nope").why === "unknown", "an unknown cabin is refused");
}
{
  const s = fresh();
  g.rentCabin(s, "cabin3");
  const r = g.buyCabin(s, "cabin3");
  ok(r.ok && g.owns(s, "cabin3") && !s.cabins.rent, "buying a rented cabin ends the rent");
  ok(s.stats.money === 5000 - g.RENT_PRICE - g.BUY_PRICE, "buying takes the price once");
  s.time += 30 * 1440;
  ok(g.hasKey(s, "cabin3"), "an owned cabin stays yours");
  ok(g.buyCabin(s, "cabin3").why === "owned", "it cannot be bought twice");
}
{
  const s = fresh(1000);
  const first = g.DECOR[0];
  ok(g.buyDecor(s, first.id).ok && s.stats.money === 1000 - first.price, "a decoration costs its price once");
  ok(g.buyDecor(s, first.id).why === "owned" && s.stats.money === 1000 - first.price, "a decoration is not sold twice");
  ok(g.shownDecor(s).includes(first.id), "a bought decoration is out");
  ok(g.toggleDecor(s, first.id) && !g.shownDecor(s).includes(first.id), "it can be put away");
  ok(g.toggleDecor(s, first.id) && g.shownDecor(s).includes(first.id), "and put back out");
  ok(!g.toggleDecor(s, "bear"), "a decoration not bought cannot be put out");
  g.buyCabin(s, "cabin2");
  const back = g.deserialize(g.serialize(s));
  ok(back && g.owns(back, "cabin2") === g.owns(s, "cabin2") && g.cabinOf(back).decor.join() === s.cabins.decor.join(), "cabins and decorations survive a save");
}
{
  const s = fresh();
  s.cabins = { v: 1, owned: ["cabin1", "x", 3], decor: ["rug", "sofa"], away: "rug", rent: { id: "cabin9", until: 5 } };
  const c = g.cleanCabins(s);
  ok(c.owned.join() === "cabin1" && c.decor.join() === "rug" && c.away.length === 0 && !c.rent, "a bad save is cleaned to what it can mean");
  s.cabins = { v: 1, owned: [], decor: "rug", away: [] };
  ok(Array.isArray(g.cabinOf(s).decor) && g.shownDecor(s).length === 0, "a save whose decorations are not a list lays out a bare room");
  s.cabins = "junk";
  ok(g.cabinOf(s).owned.length === 0, "a save with no usable cabin state starts empty");
}
{
  const ids = new Set(g.CABINS.map((c) => c.id));
  ok(ids.size === g.CABINS.length, "cabin ids are unique");
  const world = JSON.parse(readFileSync(join(root, "public/world/features.json"), "utf8"));
  const cabins = new Set(world.buildings.filter((b) => b.kind === "cabin" && !b.venueId).map((b) => b.id));
  ok(
    g.CABINS.every((c) => cabins.has(c.building)),
    "every cabin is an existing cabin building that is not a venue",
  );
  ok(
    g.DECOR.every((d, i) => i === 0 || g.DECOR[i - 1].price <= d.price),
    "the catalogue reads from cheap to dear",
  );
}
{
  const all = g.DECOR.map((d) => d.id);
  const bare = g.cabinLayout("cabin1", "Kelo cabin", []);
  const full = g.cabinLayout("cabin1", "Kelo cabin", all);
  ok(JSON.stringify(g.cabinLayout("cabin1", "Kelo cabin", all)) === JSON.stringify(full), "the same id and decorations lay out the same room");
  ok(full.props.length >= bare.props.length + all.length, "every decoration adds to the room");
  ok(
    ["bed", "kiuas", "exit"].every((k) => bare.points.some((p) => p.kind === k)),
    "the room has a bed, a sauna stove and a way out",
  );
  ok(
    bare.seats.some((q) => q.type === "bed"),
    "the bed can be lain in",
  );
  const col = g.makeCollider(full);
  const free = (x, z) => !col.collide({ x, z }, 0.3);
  ok(free(full.spawn.x, full.spawn.z), "the player arrives clear of the furniture with everything out");
  ok(free(g.CATALOGUE_AT.x, g.CATALOGUE_AT.z + 0.3), "the catalogue can be reached with everything out");
  for (const p of full.points) if (p.kind !== "exit") ok(free(p.x, p.z), `the ${p.kind} spot is reachable with everything out`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
