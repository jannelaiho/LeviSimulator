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

/** Extra poles registered by whoever places them: flat [x, z, radius, …] (props.ts flag / banner poles, decorated spruces; xcTracks.ts trail lamps). */
export const thinPoles: number[] = [];

/** how much of the walker's collision radius counts against a trunk / pole (m) */
const FOOT = 0.24;
const CELL = 6;
const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

/** A/B switch + counters for tests (window.__thinSolids) */
export const THIN_DEBUG = { off: false, hits: 0, poles: 0, list: thinPoles };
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

let px = 0, pz = 0, pr = 0, phit = false;
const trunkCb = (tx: number, tz: number, tr: number): void => {
  const dx = px - tx, dz = pz - tz;
  const d = Math.hypot(dx, dz), m = tr + pr;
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
  const cx0 = Math.floor((px - 1) / CELL), cx1 = Math.floor((px + 1) / CELL), cz0 = Math.floor((pz - 1) / CELL), cz1 = Math.floor((pz + 1) / CELL);
  for (let cz = cz0; cz <= cz1; cz++)
    for (let cx = cx0; cx <= cx1; cx++) {
      const l = cells!.get(key(cx, cz));
      if (!l) continue;
      for (let j = 0; j < l.length; j++) {
        const i = l[j];
        const dx = px - items[i], dz = pz - items[i + 1], m = items[i + 2] + pr;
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
