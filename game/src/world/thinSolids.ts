/**
 * (solid) Thin solids for somebody on foot that used to be walk-through: street / trail lamp posts, sign, flag
 * and banner poles, engine-heater posts, decorated street spruces.
 *
 * Forest tree trunks and lift towers are NOT here: they already block a walker in src/drive/impacts.ts
 * (walkSolid, trunk radius + 0.35 m), and crash / deflect skiers and cars there too.
 *
 * Deliberately not part of World.collide (queries.ts) either: that is also the "is anything near here?" probe
 * for vehicles (ploughed-yard test, 9 m radius), spawn spots (animals, rental huts) and NPC placement, and
 * every road is lined with lamp posts. Skiers and cars knock lamps / signs over or bounce off them in
 * src/drive/impacts.ts. So this is a second, on-foot-only push-out, called from the walking physics through
 * SimWorld.collideThin (src/player/worldAdapter.ts).
 *
 * Cheap: a 6 m cell hash built once on first use (a few thousand poles), 1-4 cells looked at per call. Knocked
 * over lamps / signs stop blocking (knockedDown()). The circles are the visible pole, and the walker counts as
 * slimmer than against walls (FOOT), so nothing narrow closes up.
 */
import { propsRegistry } from "./props";
import { CK, type ClimbShape } from "../sim/climbShape"; // (climb)

/** Extra poles registered by whoever places them: flat [x, z, radius, …] (props.ts flag / banner poles, decorated spruces; xcTracks.ts trail lamps). */
export const thinPoles: number[] = [];

/** how much of the walker's collision radius counts against a trunk / pole (m) */
const FOOT = 0.24;
const CELL = 6;
const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

/** A/B switch + counters for tests (window.__thinSolids) */
const TAGGED: { tag: string; x: number; z: number; r: number }[] = []; // (solid2)
export const THIN_DEBUG = { off: false, hits: 0, poles: 0, list: thinPoles, tagged: TAGGED, dyn: () => [...dyn.entries()] };
(globalThis as { __thinSolids?: typeof THIN_DEBUG }).__thinSolids = THIN_DEBUG;

let cells: Map<number, number[]> | null = null;
/** flat [x, z, r, knockableId (-1 = none)] */
const items: number[] = [];

function add(x: number, z: number, r: number, id: number): void {
  const i = items.length;
  items.push(x, z, r, id);
  const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
  const l = cells!.get(k);
  if (l) l.push(i);
  else cells!.set(k, [i]);
}
function build(): void {
  cells = new Map();
  items.length = 0;
  for (let i = 0; i + 2 < thinPoles.length; i += 3) add(thinPoles[i], thinPoles[i + 1], thinPoles[i + 2], -1);
  for (const k of propsRegistry.current?.knockables() ?? []) {
    // the knock radius (k.r) is generous for cars; the post itself is thinner. Benches, bins, racks, snowmen and fences have their own boxes / circles in World.collide.
    if (k.kind === "lamp") add(k.x, k.z, 0.1, k.id);
    else if (k.kind === "sign") add(k.x, k.z, 0.06, k.id);
    else if (k.kind === "heater") add(k.x, k.z, 0.07, k.id);
  }
  THIN_DEBUG.poles = items.length / 4;
}

/** (solid2) Add a pole after the world loaded (minigame / tour / trail signs built later): also goes into the live hash. */
export function addThinPole(x: number, z: number, r: number, tag?: string, all = false): void {
  if (!Number.isFinite(x + z + r)) return;
  if (tag) TAGGED.push({ tag, x, z, r }); // tests: one of each kind
  // all: a World.collide circle instead (skiers glance off / crash, vehicles are stopped, walkers too)
  if (all && solidSink) return solidSink(x, z, r);
  thinPoles.push(x, z, r);
  if (cells) add(x, z, r, -1);
}
/** (solid2) world/index.ts: registers a World.collide circle (WorldQueries.addCircle) */
let solidSink: ((x: number, z: number, r: number) => void) | null = null;
export function setSolidSink(f: ((x: number, z: number, r: number) => void) | null): void {
  solidSink = f;
}

/**
 * (solid2) Switchable solids for things that come and go (event stalls, huts, banners, sculptures): flat
 * [x, z, hw, hd, yaw, …] per owner; hd = 0 means a circle of radius hw. setThinSolids(owner, []) clears them.
 * Part of World.collide (world/index.ts: collideDyn), so walkers, skiers, vehicles, NPC skiers / walkers and
 * animals all meet them; not part of the on-foot collideThin.
 */
const dyn = new Map<string, number[]>();
/** (climb) optional heights per entry: flat [groundY, top above it, …] (NaN ground = the terrain there; NaN / 0 top = solid, not climbable) */
const dynH = new Map<string, number[]>();
export function setThinSolids(owner: string, list: number[], heights?: number[]): void {
  if (list.length) dyn.set(owner, list);
  else dyn.delete(owner);
  if (list.length && heights?.length)
    dynH.set(owner, heights); // (climb)
  else dynH.delete(owner);
}
/**
 * (climb) The switchable solids near (x, z) as climb shapes (src/sim/climbShape.ts), appended to out from index n;
 * returns the new count. Entries without a height are solid walls (a slap).
 */
export function dynClimbShapes(x: number, z: number, r: number, out: ClimbShape[], n: number, groundAt: (x: number, z: number) => number): number {
  for (const [owner, l] of dyn) {
    const hs = dynH.get(owner);
    for (let i = 0, k = 0; i + 4 < l.length; i += 5, k += 2) {
      const ox = l[i],
        oz = l[i + 1],
        hw = l[i + 2],
        hd = l[i + 3];
      const ext = (hd > 0 ? Math.hypot(hw, hd) : hw) + r;
      if (Math.abs(ox - x) > ext || Math.abs(oz - z) > ext) continue;
      const h = hs?.[k + 1];
      const climb = h !== undefined && Number.isFinite(h) && h > 0;
      if (!climb && hd <= 0 && hw > 0.5) continue; // big round things with no height (sculptures, stoves): leave them out like tree canopies
      const g = hs?.[k];
      const sh = (out[n] ??= { id: -1, x: 0, z: 0, c: 1, s: 0, hw: 0, hd: 0, circle: false, base: 0, h: 0, ck: 0 });
      n++;
      sh.id = -1;
      sh.x = ox;
      sh.z = oz;
      sh.c = Math.cos(l[i + 4]);
      sh.s = Math.sin(l[i + 4]);
      sh.hw = hw;
      sh.hd = Math.max(0, hd);
      sh.circle = hd <= 0;
      sh.base = g !== undefined && Number.isFinite(g) ? g : groundAt(ox, oz);
      sh.h = climb ? h : 2.5;
      sh.ck = climb ? CK.plain : CK.wall;
      sh.poly = null;
      sh.pitch = 0;
      sh.rise = 0;
      sh.slick = 0;
      sh.cop = false;
    }
  }
  return n;
}
function dynPush(): void {
  for (const [owner, l] of dyn) {
    const hs = Number.isFinite(pf) ? dynH.get(owner) : undefined; // (climb)
    for (let i = 0; i + 4 < l.length; i += 5) {
      const ox = l[i],
        oz = l[i + 1],
        hw = l[i + 2],
        hd = l[i + 3];
      if (hs) {
        // (climb) feet above its top: stand / step on it
        const h = hs[(i / 5) * 2 + 1],
          g = hs[(i / 5) * 2];
        if (h > 0 && pf >= (Number.isFinite(g) ? g : pf + 99) + h - 0.45) continue;
      }
      const rx = px - ox,
        rz = pz - oz;
      if (Math.abs(rx) > hw + hd + 1.5 || Math.abs(rz) > hw + hd + 1.5) continue;
      if (hd <= 0) {
        if (hw >= pMin) trunkCb(ox, oz, hw);
        continue;
      }
      const c = Math.cos(l[i + 4]),
        s = Math.sin(l[i + 4]);
      const lx = rx * c - rz * s,
        lz = rx * s + rz * c;
      if (Math.abs(lx) >= hw + pr || Math.abs(lz) >= hd + pr) continue;
      const cx = Math.max(-hw, Math.min(hw, lx)),
        cz = Math.max(-hd, Math.min(hd, lz));
      let ex = lx - cx,
        ez = lz - cz;
      const d = Math.hypot(ex, ez);
      let nx: number, nz: number;
      if (d > 1e-6) {
        if (d >= pr) continue;
        ex /= d;
        ez /= d;
        nx = cx + ex * pr;
        nz = cz + ez * pr;
      } else if (hw - Math.abs(lx) < hd - Math.abs(lz)) {
        nx = Math.sign(lx || 1) * (hw + pr);
        nz = lz;
      } else {
        nx = lx;
        nz = Math.sign(lz || 1) * (hd + pr);
      }
      px = ox + nx * c + nz * s;
      pz = oz - nx * s + nz * c;
      phit = true;
    }
  }
}

let px = 0,
  pz = 0,
  pr = 0,
  phit = false;
let pf = NaN; // (climb) feet height of the walker (NaN = not on foot / unknown)
/** posts (circles) thinner than this radius are left out (m) */
let pMin = 0;

/**
 * Push a circle of radius r out of the switchable solids (setThinSolids). Mutates pos; true if it moved.
 * minPost: leave out posts thinner than this radius (m), as the camera does.
 */
export function collideDyn(pos: { x: number; z: number }, r: number, feetY?: number, minPost = 0): boolean {
  if (!dyn.size || THIN_DEBUG.off) return false;
  px = pos.x;
  pz = pos.z;
  pr = r;
  pf = feetY ?? NaN; // (climb)
  pMin = minPost;
  phit = false;
  dynPush();
  if (!phit || !Number.isFinite(px + pz)) return false;
  pos.x = px;
  pos.z = pz;
  return true;
}
const trunkCb = (tx: number, tz: number, tr: number): void => {
  const dx = px - tx,
    dz = pz - tz;
  const d = Math.hypot(dx, dz),
    m = tr + pr;
  if (d >= m) return;
  if (d > 1e-4) {
    px = tx + (dx / d) * m;
    pz = tz + (dz / d) * m;
  } else px = tx + m;
  phit = true;
};

/** Push a walker (circle of radius r at pos) out of the poles. Mutates pos.x / pos.z; true if it moved. */
export function collideThin(pos: { x: number; z: number }, r: number): boolean {
  if (THIN_DEBUG.off) return false;
  if (!cells) {
    if (!propsRegistry.current) return false; // world still loading
    build();
  }
  px = pos.x;
  pz = pos.z;
  pr = Math.min(r, FOOT);
  phit = false;
  const props = propsRegistry.current;
  const cx0 = Math.floor((px - 1) / CELL),
    cx1 = Math.floor((px + 1) / CELL),
    cz0 = Math.floor((pz - 1) / CELL),
    cz1 = Math.floor((pz + 1) / CELL);
  for (let cz = cz0; cz <= cz1; cz++)
    for (let cx = cx0; cx <= cx1; cx++) {
      const l = cells!.get(key(cx, cz));
      if (!l) continue;
      for (let j = 0; j < l.length; j++) {
        const i = l[j];
        const dx = px - items[i],
          dz = pz - items[i + 1],
          m = items[i + 2] + pr;
        if (dx * dx + dz * dz >= m * m) continue;
        if (items[i + 3] >= 0 && props?.knockedDown(items[i + 3])) continue;
        trunkCb(items[i], items[i + 1], items[i + 2]);
      }
    }
  if (!phit || !Number.isFinite(px + pz)) return false;
  pos.x = px;
  pos.z = pz;
  THIN_DEBUG.hits++;
  return true;
}
