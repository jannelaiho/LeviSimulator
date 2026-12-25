import { installBrowserStubs } from "./helpers/browser.mjs";
import { WORLD_DIR, bundleWorld, buildWorld } from "./helpers/world.mjs";
import { readFileSync } from "node:fs";

installBrowserStubs();

const M = await bundleWorld(`
export { Props } from "./src/world/props.ts";
export { TuikkuSite } from "./src/world/tuikku.ts";
export { tuikkuLayout, tuikkuMenu } from "./src/interiors/tuikku.ts";
export { Rand, hashStr, makeCollider, makeLayout } from "./src/interiors/layout.ts";
export { roomGroups } from "./src/interiors/life.ts";
export { ITEMS } from "./src/sim/items.ts";
export { counterChoices, COUNTER_GROUPS } from "./src/ui/counterChoices.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const f = JSON.parse(readFileSync(`${WORLD_DIR}features.json`, "utf8"));
const venue = f.venues.find((v) => v.name === "Tuikkuu");
ok(!!venue && venue.id === "v22" && venue.kind === "restaurant", `the venue keeps its id and kind (${venue?.id} ${venue?.kind})`);

{
  const groups = new Set(M.COUNTER_GROUPS.map((g) => g.id));
  for (const kind of ["counter", "bar"]) {
    const m = M.tuikkuMenu(kind, () => 0);
    const ch = M.counterChoices(m.items, 1000, (id) => M.ITEMS[id].price);
    const unknown = m.items.filter((e) => e.kind === "item" && !M.ITEMS[e.id]);
    ok(unknown.length === 0, `${kind}: every row is a game item (${unknown.map((e) => e.id).join(", ") || "all"})`);
    const loose = ch.filter((c) => !groups.has(c.group));
    ok(loose.length === 0, `${kind}: every row sits in a counter group (${loose.map((c) => c.id).join(", ") || "all"})`);
    const unpriced = ch.filter((c) => c.price === undefined);
    ok(unpriced.length === 0, `${kind}: every row shows its price (${unpriced.map((c) => c.id).join(", ") || "all"})`);
    const claims = m.items.filter((e) => /hour/i.test(e.label));
    ok(claims.length === 0, `${kind}: no row promises a discount the till does not give (${claims.map((e) => e.label).join("; ") || "none"})`);
    ok(new Set(ch.map((c) => c.group)).size >= 3, `${kind}: the rows fall into ${new Set(ch.map((c) => c.group)).size} groups`);
  }
}

{
  const seed = M.hashStr(venue.id + ":" + venue.kind);
  const lay = M.tuikkuLayout({ id: venue.id, kind: venue.kind, name: venue.name, area: 300 }, new M.Rand(seed), seed);
  const inRoom = (x, z) => lay.rooms.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
  const inSolid = (x, z, m = 0) => lay.solids.find((r) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m);
  const FACE_SEARCH_M = 1.3;
  const sideOf = (r, x, z) => {
    const dx = Math.max(r.x0 - x, 0, x - r.x1),
      dz = Math.max(r.z0 - z, 0, z - r.z1);
    if (dx > 0 === dz > 0) return null;
    return dx > 0 ? { d: dx, nx: x > r.x1 ? 1 : -1, nz: 0, r } : { d: dz, nx: 0, nz: z > r.z1 ? 1 : -1, r };
  };
  const counters = lay.points.filter((p) => p.kind === "bar" || p.kind === "counter");
  ok(counters.length === 3, `three serving counters: the food line, the bar, the fell buffet (${counters.length})`);
  for (const p of counters) {
    let best = null;
    for (const r of lay.solids) {
      const s = sideOf(r, p.x, p.z);
      if (s && s.d < FACE_SEARCH_M && (!best || s.d < best.d)) best = s;
    }
    ok(!!best, `"${p.label}": a solid within ${FACE_SEARCH_M} m faces the customer (${best ? best.d.toFixed(2) + " m" : "none"})`);
    if (!best) continue;
    const r = best.r;
    const blocked = [];
    for (let t = 0.05; t <= best.d + 0.5; t += 0.1) {
      const span = best.nx !== 0 ? [r.z0, r.z1] : [r.x0, r.x1];
      for (let u = span[0] + 0.1; u < span[1] - 0.1; u += 0.25) {
        const x = best.nx !== 0 ? (best.nx > 0 ? r.x1 : r.x0) + best.nx * t : u;
        const z = best.nz !== 0 ? (best.nz > 0 ? r.z1 : r.z0) + best.nz * t : u;
        const hit = lay.solids.find((q) => q !== r && x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1);
        if (hit) blocked.push(`${x.toFixed(1)},${z.toFixed(1)}`);
      }
    }
    ok(blocked.length === 0, `"${p.label}": the customer side is open (${blocked.slice(0, 3).join("; ") || "clear"})`);
  }
  const lost = [];
  for (const p of lay.points) if (!inRoom(p.x, p.z)) lost.push(`point ${p.kind}`);
  for (const s of lay.spots) if (!inRoom(s.x, s.z)) lost.push(`spot ${s.role}`);
  for (const s of lay.seats) if (!inRoom(s.x, s.z)) lost.push(`seat ${s.type}`);
  ok(lost.length === 0, `every point, spot and seat is in a room (${lost.slice(0, 4).join(", ") || "all"})`);
  const stuck = [];
  for (const s of lay.spots)
    if (s.seat === undefined && s.act !== "staff" && s.act !== "dj" && inSolid(s.x, s.z)) stuck.push(`${s.role} ${s.x.toFixed(1)},${s.z.toFixed(1)}`);
  ok(stuck.length === 0, `no standing guest inside a solid (${stuck.slice(0, 4).join("; ") || "none"})`);
  const stairs = lay.points.filter((p) => p.kind === "lift");
  ok(
    stairs.length === 2 && stairs.every((p) => p.to && inRoom(p.to.x, p.to.z) && !inSolid(p.to.x, p.to.z, 0.3)),
    `the stairs down and up land in a room, clear of the furniture (${stairs.map((p) => p.to && `${p.to.x.toFixed(1)},${p.to.z.toFixed(1)}`).join(" · ")})`,
  );
  ok(inRoom(lay.spawn.x, lay.spawn.z) && !inSolid(lay.spawn.x, lay.spawn.z, 0.3), "the way in is in the hall, clear of the furniture");
  const groups = M.roomGroups(lay.rooms);
  ok(new Set(groups).size === 2, `the hall and the fell buffet are apart: people downstairs are not drawn upstairs (${groups.join(",")})`);
  const split = [];
  for (const v of f.venues) {
    const b = f.buildings.find((q) => q.venueId === v.id);
    const area = b
      ? Math.abs(b.points.reduce((a, p, i) => a + p[0] * b.points[(i + 1) % b.points.length][1] - b.points[(i + 1) % b.points.length][0] * p[1], 0)) / 2
      : 0;
    const l = M.makeLayout({ id: v.id, kind: v.kind, name: v.name, area, own: /your hotel/i.test(v.name) });
    const g = M.roomGroups(l.rooms);
    for (const o of l.openings) {
      const near = l.rooms.map((r, i) => (o.x >= r.x0 - 0.3 && o.x <= r.x1 + 0.3 && o.z >= r.z0 - 0.3 && o.z <= r.z1 + 0.3 ? g[i] : -1)).filter((x) => x >= 0);
      if (new Set(near).size > 1) split.push(`${v.name} ${o.x.toFixed(1)},${o.z.toFixed(1)}`);
    }
  }
  ok(split.length === 0, `in every venue the rooms a door or window joins are drawn together (${split.slice(0, 3).join("; ") || "all"})`);
  const col = M.makeCollider(lay);
  ok(col.exitZones.length >= 1, `walking back out through the door leaves (${col.exitZones.length} exit zone)`);
}

{
  const { create } = M.TuikkuSite;
  const { finishOpenYards } = M.Props.prototype;
  // the areas dressed after the streets are planned round the site, so only what is placed before them must agree
  let streetProps = 0;
  M.Props.prototype.finishOpenYards = function () {
    streetProps = this.knockRecs.length;
    finishOpenYards.call(this);
  };
  const propsOf = (makeSite) => {
    M.TuikkuSite.create = makeSite;
    const { tuikku, props } = buildWorld(M);
    return {
      site: tuikku,
      list: props
        .knockables()
        .slice(0, streetProps)
        .map((k) => `${k.id}:${k.kind}:${k.x.toFixed(2)}:${k.z.toFixed(2)}`),
    };
  };
  const off = propsOf(() => null);
  const on = propsOf(create);
  ok(!!on.site, "the site builds from the map (the OSM octagon and its venue are there)");
  const diff = on.list.filter((k, i) => k !== off.list[i]);
  ok(on.list.length === off.list.length && diff.length === 0, `the same ${off.list.length} knockable props with and without the site (${diff.length} differ)`);
  const t = on.site?.stats.tris;
  ok(!!t && t.total < 60000, `the exterior is ${t?.total} triangles (shell ${t?.shell}, detail ${t?.detail}, glass ${t?.glass})`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
