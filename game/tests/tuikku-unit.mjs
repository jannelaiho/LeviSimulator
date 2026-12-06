// Node unit checks for Tuikkuu, the panorama restaurant (src/interiors/tuikku.ts, src/world/tuikku.ts): its two
// menus price and group every row like any other counter on the choice wheel; inside, every counter has a solid
// within reach with an open customer side (the counter-face rule), every point, spot and seat is in a room, and the
// standing guests, the stair landings and the way in are clear of the solids; outside, building the site before
// the props moves no knockable prop, so a client with the flag off (an old one during a deploy) and one with it on
// agree on every prop id.
//   node tests/tuikku-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// Bundled in memory with esbuild like tests/seats-unit.mjs; a do-nothing canvas stands in while the world builds.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;

const ctx2d = () =>
  new Proxy(
    {},
    {
      get(t, k) {
        if (k in t) return t[k];
        if (k === "getImageData") return (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (k === "measureText") return (s) => ({ width: String(s).length * 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
        if (k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern") return () => ({ addColorStop() {} });
        return () => {};
      },
      set(t, k, v) {
        t[k] = v;
        return true;
      },
    },
  );
const noop = () => {};
globalThis.document = {
  createElement: (n) =>
    n === "canvas"
      ? { width: 1, height: 1, style: {}, getContext: ctx2d, toDataURL: () => "", addEventListener: noop }
      : { style: {}, appendChild: noop, addEventListener: noop },
  querySelector: () => null,
  body: { appendChild: noop },
  addEventListener: noop,
};
globalThis.window = globalThis;
globalThis.addEventListener = noop;
globalThis.removeEventListener = noop;
globalThis.requestAnimationFrame = () => 0;
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.screen = { width: 1920, height: 1080 };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.matchMedia = () => ({ matches: false });
globalThis.Image = class {};

const out = await build({
  stdin: {
    contents: `
export { Heightfield, buildTerrain } from "./src/world/terrain.ts";
export { WorldQueries } from "./src/world/queries.ts";
export { GlowMap } from "./src/world/lights.ts";
export { Town } from "./src/world/town.ts";
export { XcTracks } from "./src/world/xcTracks.ts";
export { Yards } from "./src/world/yards.ts";
export { Props } from "./src/world/props.ts";
export { setSolidSink } from "./src/world/thinSolids.ts";
export { KeepClear } from "./src/world/keepClear.ts";
export { TuikkuSite } from "./src/world/tuikku.ts";
export { tuikkuLayout, tuikkuMenu } from "./src/interiors/tuikku.ts";
export { Rand, hashStr, makeCollider, makeLayout } from "./src/interiors/layout.ts";
export { roomGroups } from "./src/interiors/life.ts";
export { ITEMS } from "./src/sim/items.ts";
export { counterChoices, COUNTER_GROUPS } from "./src/ui/counterChoices.ts";
export { XC_ENABLED } from "./src/flags.ts";
`,
    resolveDir: ROOT,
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
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const W = ROOT + "public/world/";
const meta = JSON.parse(readFileSync(W + "meta.json", "utf8"));
const f = JSON.parse(readFileSync(W + "features.json", "utf8"));
const venue = f.venues.find((v) => v.name === "Tuikkuu");
ok(!!venue && venue.id === "v22" && venue.kind === "restaurant", `the venue keeps its id and kind (${venue?.id} ${venue?.kind})`);

// ---- the menus on the choice wheel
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

// ---- the interior: counters, spots, seats, stairs
{
  const seed = M.hashStr(venue.id + ":" + venue.kind);
  const lay = M.tuikkuLayout({ id: venue.id, kind: venue.kind, name: venue.name, area: 300 }, new M.Rand(seed), seed);
  const inRoom = (x, z) => lay.rooms.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
  const inSolid = (x, z, m = 0) => lay.solids.find((r) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m);
  // the counter-face rule (open pull request #63, src/interiors/counterFaces.ts): the nearest solid side the point
  // stands square in front of, within 1.3 m, is where the customer is served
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
    // the customer side is open: from the face out to the point and half a metre past it, along the whole face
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
  // (staff and the DJ stand behind their counters and booth, seated people on their furniture)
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
  // every other room: rooms joined by a door or a window are in one group, so nobody visible is hidden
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

// ---- outside: the deck and furniture before the props move no knockable prop (old and new clients agree on ids)
{
  const hb = readFileSync(W + meta.heightFile);
  const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
  const terrain = M.buildTerrain(hf, { image: {} }, 2);
  const info = console.info;
  console.info = noop;
  /** the props as world/index.ts places them, with or without the restaurant's site */
  const propsOf = (withSite) => {
    const q = new M.WorldQueries(f, meta.size / 2);
    q.groundAt = (x, z) => hf.heightAt(x, z);
    M.setSolidSink((x, z, r) => q.addCircle(x, z, r));
    const glow = new M.GlowMap(meta.size / 2, 8);
    const town = new M.Town(hf, f, q, glow, [], terrain.uniforms);
    const site = withSite ? M.TuikkuSite.create(hf, f, q, glow, [], terrain.uniforms, town.group) : null;
    const xc = M.XC_ENABLED ? new M.XcTracks(hf, f, glow, [], terrain.uniforms, terrain.heightTex, terrain.detailTex) : null;
    if (xc)
      for (let i = 0, l = xc.solids; i + 4 < l.length; i += 5)
        l[i + 3] > 0 ? q.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : q.addCircle(l[i], l[i + 1], l[i + 2]);
    const keepClear = new M.KeepClear();
    keepClear.doors(town.doors, f.venues);
    const props = new M.Props(hf, f, q, town, glow, [], terrain.uniforms, keepClear);
    new M.Yards(hf, f, q, town, props.occ, props.avoid, glow, terrain.uniforms);
    // the open-area dressing adds its own knockables after these and keeps off the site; it ships on clients that
    // already build the site, so only the ones placed before it must agree
    const streetProps = props.knockRecs.length;
    props.finishOpenYards();
    return {
      site,
      list: props
        .knockables()
        .slice(0, streetProps)
        .map((k) => `${k.id}:${k.kind}:${k.x.toFixed(2)}:${k.z.toFixed(2)}`),
    };
  };
  const off = propsOf(false);
  const on = propsOf(true);
  console.info = info;
  ok(!!on.site, "the site builds from the map (the OSM octagon and its venue are there)");
  const diff = on.list.filter((k, i) => k !== off.list[i]);
  ok(on.list.length === off.list.length && diff.length === 0, `the same ${off.list.length} knockable props with and without the site (${diff.length} differ)`);
  const t = on.site?.stats.tris;
  ok(!!t && t.total < 60000, `the exterior is ${t?.total} triangles (shell ${t?.shell}, detail ${t?.detail}, glass ${t?.glass})`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
