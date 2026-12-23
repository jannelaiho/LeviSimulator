import { isLeftOut } from "./propsTypes";
import { propsRegistry } from "./propsRegistry";
import { CK, type ClimbShape } from "../sim/climbShape";
import { dist2 } from "../sim/dist";

export const thinPoles: number[] = [];

const FOOT = 0.24;
const CELL = 6;
const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

const TAGGED: { tag: string; x: number; z: number; r: number }[] = [];
export const THIN_DEBUG = { off: false, hits: 0, poles: 0, list: thinPoles, tagged: TAGGED, dyn: () => dynOwners.map((o, i) => [o, dynLists[i]] as const) };
(globalThis as { __thinSolids?: typeof THIN_DEBUG }).__thinSolids = THIN_DEBUG;

let cells: Map<number, number[]> | null = null;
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
    if (isLeftOut(k)) continue;
    if (k.kind === "lamp") add(k.x, k.z, 0.1, k.id);
    else if (k.kind === "sign") add(k.x, k.z, 0.06, k.id);
    else if (k.kind === "heater") add(k.x, k.z, 0.07, k.id);
  }
  THIN_DEBUG.poles = items.length / 4;
}

export function addThinPole(x: number, z: number, r: number, tag?: string, all = false): void {
  if (!Number.isFinite(x + z + r)) return;
  if (tag) TAGGED.push({ tag, x, z, r });
  if (all && solidSink) return solidSink(x, z, r);
  thinPoles.push(x, z, r);
  if (cells) add(x, z, r, -1);
}
let solidSink: ((x: number, z: number, r: number) => void) | null = null;
export function setSolidSink(f: ((x: number, z: number, r: number) => void) | null): void {
  solidSink = f;
}

const dynOwners: string[] = [];
const dynLists: number[][] = [];
const dynHeights: (number[] | undefined)[] = [];
const dynTops: (number[] | undefined)[] = [];
/** `heights` (base and height of each) makes the solids climbable. `tops` (one world height each) only lets thrown things fly over. */
export function setThinSolids(owner: string, list: number[], heights?: number[], tops?: number[]): void {
  const i = dynOwners.indexOf(owner);
  if (!list.length) {
    if (i >= 0) {
      dynOwners.splice(i, 1);
      dynLists.splice(i, 1);
      dynHeights.splice(i, 1);
      dynTops.splice(i, 1);
    }
    return;
  }
  const h = heights?.length ? heights : undefined;
  if (i >= 0) {
    dynLists[i] = list;
    dynHeights[i] = h;
    dynTops[i] = tops;
  } else {
    dynOwners.push(owner);
    dynLists.push(list);
    dynHeights.push(h);
    dynTops.push(tops);
  }
}
const SAME_M = 0.005;
/** Round things of one owner, added again every frame and handed on only when one moved. */
export class RoundSolids {
  private list: number[] = [];
  private tops: number[] = [];
  private shown: number[] = [];
  private shownTops: number[] = [];

  constructor(private owner: string) {}

  add(x: number, z: number, r: number, top: number): void {
    this.list.push(x, z, r, 0, 0);
    this.tops.push(top);
  }

  publish(): void {
    if (!same(this.list, this.shown) || !same(this.tops, this.shownTops)) {
      [this.list, this.shown] = [this.shown, this.list];
      [this.tops, this.shownTops] = [this.shownTops, this.tops];
      setThinSolids(this.owner, this.shown, undefined, this.shownTops);
    }
    this.list.length = this.tops.length = 0;
  }
}
function same(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > SAME_M) return false;
  return true;
}
export function dynClimbShapes(x: number, z: number, r: number, out: ClimbShape[], n: number, groundAt: (x: number, z: number) => number): number {
  for (let di = 0; di < dynLists.length; di++) {
    const l = dynLists[di];
    const hs = dynHeights[di];
    for (let i = 0, k = 0; i + 4 < l.length; i += 5, k += 2) {
      const ox = l[i],
        oz = l[i + 1],
        hw = l[i + 2],
        hd = l[i + 3];
      const ext = (hd > 0 ? dist2(hw, hd) : hw) + r;
      if (Math.abs(ox - x) > ext || Math.abs(oz - z) > ext) continue;
      const h = hs?.[k + 1];
      const climb = h !== undefined && Number.isFinite(h) && h > 0;
      if (!climb && hd <= 0 && hw > 0.5) continue;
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
      sh.grid = null;
      sh.gable = null;
    }
  }
  return n;
}
function dynPush(thrown: boolean, from = 0, to = dynLists.length): void {
  const withHeights = Number.isFinite(pv[3]);
  for (let di = from; di < to; di++) {
    const l = dynLists[di];
    const hs = withHeights ? dynHeights[di] : undefined;
    const tops = thrown && withHeights ? dynTops[di] : undefined;
    for (let i = 0; i + 4 < l.length; i += 5) {
      const ox = l[i],
        oz = l[i + 1],
        hw = l[i + 2],
        hd = l[i + 3];
      if (tops && pv[3] >= tops[i / 5]) continue;
      if (hs) {
        const h = hs[(i / 5) * 2 + 1],
          g = hs[(i / 5) * 2];
        if (h > 0 && pv[3] >= (Number.isFinite(g) ? g : pv[3] + 99) + h - (thrown ? 0 : 0.45)) continue;
      }
      const rx = pv[0] - ox,
        rz = pv[1] - oz;
      if (Math.abs(rx) > hw + hd + 1.5 || Math.abs(rz) > hw + hd + 1.5) continue;
      if (hd <= 0) {
        if (hw >= pv[4]) trunkCb(ox, oz, hw);
        continue;
      }
      const c = Math.cos(l[i + 4]),
        s = Math.sin(l[i + 4]);
      const lx = rx * c - rz * s,
        lz = rx * s + rz * c;
      if (Math.abs(lx) >= hw + pv[2] || Math.abs(lz) >= hd + pv[2]) continue;
      const cx = Math.max(-hw, Math.min(hw, lx)),
        cz = Math.max(-hd, Math.min(hd, lz));
      let ex = lx - cx,
        ez = lz - cz;
      const d = dist2(ex, ez);
      let nx: number, nz: number;
      if (d > 1e-6) {
        if (d >= pv[2]) continue;
        ex /= d;
        ez /= d;
        nx = cx + ex * pv[2];
        nz = cz + ez * pv[2];
      } else if (hw - Math.abs(lx) < hd - Math.abs(lz)) {
        nx = Math.sign(lx || 1) * (hw + pv[2]);
        nz = lz;
      } else {
        nx = lx;
        nz = Math.sign(lz || 1) * (hd + pv[2]);
      }
      pv[0] = ox + nx * c + nz * s;
      pv[1] = oz - nx * s + nz * c;
      phit = true;
    }
  }
}

const pv = new Float64Array([0, 0, 0, NaN, 0]);
let phit = false;

export function collideDyn(pos: { x: number; z: number }, r: number, feetY?: number, minPost = 0, thrown = false): boolean {
  if (!dynLists.length || THIN_DEBUG.off) return false;
  pv[0] = pos.x;
  pv[1] = pos.z;
  pv[2] = r;
  pv[3] = feetY ?? NaN;
  pv[4] = minPost;
  phit = false;
  dynPush(thrown);
  if (!phit || !Number.isFinite(pv[0] + pv[1])) return false;
  pos.x = pv[0];
  pos.z = pv[1];
  return true;
}

export function touchesSolidOf(owner: string, x: number, z: number, r: number): boolean {
  const di = dynOwners.indexOf(owner);
  if (di < 0) return false;
  pv[0] = x;
  pv[1] = z;
  pv[2] = r;
  pv[3] = NaN;
  pv[4] = 0;
  phit = false;
  dynPush(false, di, di + 1);
  return phit;
}
const trunkCb = (tx: number, tz: number, tr: number): void => {
  const dx = pv[0] - tx,
    dz = pv[1] - tz;
  const d = dist2(dx, dz),
    m = tr + pv[2];
  if (d >= m) return;
  if (d > 1e-4) {
    pv[0] = tx + (dx / d) * m;
    pv[1] = tz + (dz / d) * m;
  } else pv[0] = tx + m;
  phit = true;
};

export function collideThin(pos: { x: number; z: number }, r: number): boolean {
  if (THIN_DEBUG.off) return false;
  if (!cells) {
    if (!propsRegistry.current) return false;
    build();
  }
  pv[0] = pos.x;
  pv[1] = pos.z;
  pv[2] = Math.min(r, FOOT);
  phit = false;
  const props = propsRegistry.current;
  const cx0 = Math.floor((pv[0] - 1) / CELL),
    cx1 = Math.floor((pv[0] + 1) / CELL),
    cz0 = Math.floor((pv[1] - 1) / CELL),
    cz1 = Math.floor((pv[1] + 1) / CELL);
  for (let cz = cz0; cz <= cz1; cz++)
    for (let cx = cx0; cx <= cx1; cx++) {
      const l = cells!.get(key(cx, cz));
      if (!l) continue;
      for (let j = 0; j < l.length; j++) {
        const i = l[j];
        const dx = pv[0] - items[i],
          dz = pv[1] - items[i + 1],
          m = items[i + 2] + pv[2];
        if (dx * dx + dz * dz >= m * m) continue;
        if (items[i + 3] >= 0 && props?.knockedDown(items[i + 3])) continue;
        trunkCb(items[i], items[i + 1], items[i + 2]);
      }
    }
  if (!phit || !Number.isFinite(pv[0] + pv[1])) return false;
  pos.x = pv[0];
  pos.z = pv[1];
  THIN_DEBUG.hits++;
  return true;
}
