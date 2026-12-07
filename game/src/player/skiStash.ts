/**
 * (skistash) Stash your skis instead of carrying them all day (sim side: src/sim/skiStash.ts).
 *
 *  - Hold Q (the skis action's long press, src/player/builtinActions.ts) or the equipment wheel's "Skis in the snow"
 *    slot (touch: the HANDS fan): next to a ski rack (bars, lift ticket booths: the racks of src/world/props.ts) the
 *    pair goes in the rack, anywhere else off the road it is planted upright in the snow with the poles crossed.
 *    (Putting them away into your inventory instead is the wheel's "Put skis away / Carry skis" slot.)
 *  - E at the stash takes them back (priority just under the pick-up of things at your feet).
 *  - the minimap / trail map show a 🎿 for your own stash (the shared event marker list, src/events/markers.ts).
 *  - multiplayer: the stash pose goes out over the existing quest relay as ["q", "mark", "skistash",
 *    [xCm, zCm, yaw4096, rack, colour]] (resent every STASH_RESEND_S so joiners see it; "leave" when picked up).
 *    No worker change: unknown quest ids pass the room's validQuest. Others only see it; nobody can take it.
 *    Hook for a later "steal a player's skis" (src/crime/skirob.ts): an E action at a remote stash here that sends
 *    a "take" op; the owner's client clears its stash (like skirob's takeFrom) and the thief gets a StolenSkis.
 */
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import type { Net } from "../net";
import { registerAction, PRIORITY } from "./actions";
import { propsRegistry } from "../world/props";
import { eventMarkers } from "../events/markers";
import { canStash, stashOf, stashName, STASH_REACH, type SkiStash } from "../sim/skiStash";

const QID = "skistash";
const STASH_RESEND_S = 20;
/** how close to a rack's line counts as "at the rack" (m) */
const RACK_NEAR = 2.4;
/** half the usable rack length (the racks are 3.2 m between posts) */
const RACK_HALF = 1.3;
/** pair colours (wire index): downhill rental, XC classic, XC skate, "borrowed" */
const COLORS = ["#d8342b", "#2f7fd8", "#22a39a", "#f2c230"];

interface Rack {
  /** centre of the rack's ski line (where the items lean), local x axis (ax, az), yaw */
  x: number;
  z: number;
  ax: number;
  az: number;
  yaw: number;
}

let racks: Rack[] | null = null;
function rackList(): Rack[] {
  if (racks) return racks;
  const pr = propsRegistry.current;
  if (!pr) return [];
  const by = new Map<number, { x: number; z: number; yaw: number }[]>();
  for (const t of pr.takeables()) {
    if ((t.kind !== "skis" && t.kind !== "board") || t.rack < 0) continue;
    let l = by.get(t.rack);
    if (!l) by.set(t.rack, (l = []));
    l.push(t);
  }
  const out: Rack[] = [];
  for (const l of by.values()) {
    // items sit at lp + lx (cos, -sin) + 0.22 (sin, cos): project them on the rack axis for the centre of the line
    const yaw = l[0].yaw,
      ax = Math.cos(yaw),
      az = -Math.sin(yaw);
    let lo = Infinity,
      hi = -Infinity;
    for (const it of l) {
      const u = it.x * ax + it.z * az;
      lo = Math.min(lo, u);
      hi = Math.max(hi, u);
    }
    const u0 = l[0].x * ax + l[0].z * az,
      mid = (lo + hi) / 2;
    out.push({ x: l[0].x + (mid - u0) * ax, z: l[0].z + (mid - u0) * az, ax, az, yaw });
  }
  if (out.length) racks = out;
  return out;
}

/** Where Hold Q would put the skis now (null = can't stash here): a rack slot, or planted in front of you. */
export function stashSpot(s: SimState): { x: number; z: number; yaw: number; rack: boolean } | null {
  if (!canStash(s)) return null;
  const p = s.player;
  let best: { x: number; z: number; yaw: number; rack: boolean } | null = null,
    bd = RACK_NEAR;
  for (const r of rackList()) {
    if (Math.abs(r.x - p.x) > 6 || Math.abs(r.z - p.z) > 6) continue;
    const u = Math.max(-RACK_HALF, Math.min(RACK_HALF, (p.x - r.x) * r.ax + (p.z - r.z) * r.az));
    const x = r.x + u * r.ax,
      z = r.z + u * r.az;
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bd) {
      bd = d;
      best = { x, z, yaw: r.yaw, rack: true }; // the model leans against the front of the rack's own skis
    }
  }
  if (best) return best;
  if (p.onRoad !== false) return null; // planted in snow, not in the road
  const fx = -Math.sin(p.yaw),
    fz = -Math.cos(p.yaw);
  return { x: p.x + fx * 0.9, z: p.z + fz * 0.9, yaw: p.yaw, rack: false };
}

/** The Hold Q label / wheel slot text for stashing here, or null. */
export function stashLabel(s: SimState): string | null {
  const sp = stashSpot(s);
  if (!sp) return null;
  const gear = s.drive?.skis?.kind === "board" ? "snowboard" : "skis";
  return sp.rack ? `put your ${gear} in the rack` : `plant your ${gear} in the snow`;
}

/** The command for stashing here, or null. */
export function stashCommand(s: SimState): Command | null {
  const sp = stashSpot(s);
  return sp ? { type: "skiHire", a: "stash", ...sp } : null;
}

const colorOf = (st: SkiStash): number => (st.stolen ? 3 : st.xc === "classic" ? 1 : st.xc === "skate" ? 2 : 0);

// ---------------------------------------------------------------- model

const SKI = new THREE.BoxGeometry(0.085, 1.72, 0.022);
const BOARD = new THREE.BoxGeometry(0.28, 1.45, 0.022);
const BIND = new THREE.BoxGeometry(0.1, 0.22, 0.06);
const BOARD_BIND = new THREE.BoxGeometry(0.2, 0.11, 0.06);
const POLE = new THREE.CylinderGeometry(0.011, 0.011, 1.25, 5);
const BASKET = new THREE.CylinderGeometry(0.05, 0.05, 0.012, 8);
const GRIP = new THREE.CylinderGeometry(0.018, 0.018, 0.14, 6);
const MAT_POLE = new THREE.MeshLambertMaterial({ color: 0xaab0b8 });
const MAT_DARK = new THREE.MeshLambertMaterial({ color: 0x1d1f24 });
const MATS = COLORS.map((c) => new THREE.MeshLambertMaterial({ color: c }));

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, rz = 0): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.rotation.set(rx, 0, rz);
  o.castShadow = true;
  return o;
}

/** A pair (+ poles) in the group's frame: rack = leaning on the rack bar (local -z), else planted upright, crossed. */
function buildPair(rack: boolean, color: number, board: boolean): THREE.Group {
  const g = new THREE.Group();
  const mat = MATS[color] ?? MATS[0];
  if (board) {
    const lean = rack ? -0.45 : -0.15;
    const z = rack ? 0.2 : 0;
    g.add(mesh(BOARD, mat, 0, 0.78 - (rack ? 0 : 0.08), z, lean));
    for (const y of [0.57, 1.02]) g.add(mesh(BOARD_BIND, MAT_DARK, 0, y - (rack ? 0 : 0.08), z + 0.05, lean));
    return g;
  }
  if (rack) {
    const lean = -0.45;
    for (const dx of [-0.045, 0.045]) {
      g.add(mesh(SKI, mat, dx, 0.88, 0.2, lean));
      g.add(mesh(BIND, MAT_DARK, dx, 0.6, 0.33, lean));
    }
    for (const dx of [0.16, 0.2]) {
      g.add(mesh(POLE, MAT_POLE, dx, 0.66, 0.14, lean * 0.8));
      g.add(mesh(GRIP, MAT_DARK, dx, 1.24, -0.12, lean * 0.8));
    }
    return g;
  }
  // planted: tails ~25 cm in the snow, the two skis leaning into each other at the top
  const sink = 0.25;
  for (const sd of [-1, 1]) {
    g.add(mesh(SKI, mat, sd * 0.07, 0.86 - sink, 0, 0, sd * 0.05));
    g.add(mesh(BIND, MAT_DARK, sd * 0.065, 0.62 - sink, 0.04, 0, sd * 0.05));
  }
  // poles crossed in an X just in front of the skis, baskets in the snow
  for (const sd of [-1, 1]) {
    const tilt = sd * 0.42;
    const pole = new THREE.Group();
    pole.position.set(sd * 0.26, 0, 0.2 + sd * 0.02);
    pole.rotation.z = tilt;
    pole.add(mesh(POLE, MAT_POLE, 0, 0.625 - 0.12, 0));
    pole.add(mesh(BASKET, MAT_DARK, 0, 0.06, 0));
    pole.add(mesh(GRIP, MAT_DARK, 0, 1.2 - 0.12, 0));
    g.add(pole);
  }
  return g;
}

// ---------------------------------------------------------------- glue

export interface SkiStashDeps {
  scene: THREE.Scene;
  world: { heightAt(x: number, z: number): number };
  net: Net;
  getState: () => SimState;
}

export class SkiStashView {
  private group = new THREE.Group();
  private mine: { g: THREE.Group; sig: string } | null = null;
  private remote = new Map<number, { g: THREE.Group; sig: string }>();
  private sentSig = "";
  private resendT = 0;
  private pruneT = 0;

  constructor(private o: SkiStashDeps) {
    this.group.name = "ski-stash";
    o.scene.add(this.group);

    registerAction({
      id: "skistash:fetch",
      priority: PRIORITY.pickUp - 4,
      label: (s) => {
        const st = this.reach(s);
        if (!st) return null;
        if (s.stats.hasSkis) return `Swap for ${stashName(st)}`;
        return st.rack ? `Take ${stashName(st)} from the rack` : `Take ${stashName(st)}`;
      },
      at: (s) => {
        const st = this.reach(s);
        return st ? { x: st.x, z: st.z, r: 0.3 } : null;
      },
      run: (s, c) => {
        if (!this.reach(s)) return false;
        c.push({ type: "skiHire", a: "fetchStash" });
      },
    });

    // remote stashes over the quest relay
    const prevQ = o.net.onQuest;
    o.net.onQuest = (id, nick, op, qid, data) => {
      if (qid !== QID) return prevQ?.(id, nick, op, qid, data);
      if (id === o.net.selfId) return;
      if (op === "leave") return this.dropRemote(id);
      if (op !== "mark" || !Array.isArray(data) || data.length < 5 || !data.every((v) => typeof v === "number")) return;
      const [xc, zc, yq, rk, col, bd = 0] = data as number[];
      this.place(id, xc / 100, zc / 100, (yq / 4096) * Math.PI * 2, rk === 1, col | 0, bd === 1);
    };
  }

  /** your stash within E reach (outdoors, on foot / on skis standing) */
  private reach(s: SimState): SkiStash | null {
    const st = stashOf(s);
    const p = s.player;
    if (!st || s.interior || p.butt || (p.mode !== "walk" && p.mode !== "ski") || (p.mode === "ski" && p.speed > 1)) return null;
    return Math.hypot(st.x - p.x, st.z - p.z) < STASH_REACH ? st : null;
  }

  private place(id: number, x: number, z: number, yaw: number, rack: boolean, color: number, board: boolean): void {
    const sig = `${Math.round(x * 10)}|${Math.round(z * 10)}|${Math.round(yaw * 100)}|${rack}|${color}|${board}`;
    const cur = this.remote.get(id);
    if (cur?.sig === sig) return;
    if (cur) this.group.remove(cur.g);
    const g = this.build(x, z, yaw, rack, color, board);
    this.remote.set(id, { g, sig });
  }

  private dropRemote(id: number): void {
    const cur = this.remote.get(id);
    if (!cur) return;
    this.group.remove(cur.g);
    this.remote.delete(id);
  }

  private build(x: number, z: number, yaw: number, rack: boolean, color: number, board: boolean): THREE.Group {
    const g = buildPair(rack, color, board);
    g.position.set(x, this.o.world.heightAt(x, z), z);
    g.rotation.y = yaw;
    this.group.add(g);
    return g;
  }

  /** per frame, after events.update (the marker list is refilled there) */
  update(dt: number): void {
    const s = this.o.getState();
    const st = stashOf(s);
    // own pair in the world
    const board = st?.stolen?.kind === "board";
    const sig = st ? `${st.x}|${st.z}|${st.yaw}|${st.rack}|${colorOf(st)}|${board}` : "";
    if ((this.mine?.sig ?? "") !== sig) {
      if (this.mine) this.group.remove(this.mine.g);
      this.mine = st ? { g: this.build(st.x, st.z, st.yaw, st.rack, colorOf(st), board), sig } : null;
    }
    if (st)
      eventMarkers.push({
        x: st.x,
        z: st.z,
        icon: board ? "🏂" : "🎿",
        label: `Your ${board ? "snowboard" : "skis"}${st.rack ? " (rack)" : ""}`,
        active: false,
        kind: "ping",
      });

    // relay: on change, then every STASH_RESEND_S for joiners
    const net = this.o.net;
    const online = net.client.isOnline;
    this.resendT -= dt;
    if (online && (sig !== this.sentSig || (st && this.resendT <= 0))) {
      const ok = st
        ? net.sendQuest("mark", QID, [
            Math.round(st.x * 100),
            Math.round(st.z * 100),
            Math.round(((((st.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2)) * 4096) % 4096,
            st.rack ? 1 : 0,
            colorOf(st),
            board ? 1 : 0,
          ])
        : net.sendQuest("leave", QID, []);
      if (ok) {
        this.sentSig = sig;
        this.resendT = STASH_RESEND_S;
      }
    } else if (!online) this.sentSig = "";
    // players who left take their stash with them
    this.pruneT -= dt;
    if (this.pruneT <= 0 && this.remote.size) {
      this.pruneT = 2;
      for (const id of [...this.remote.keys()]) if (!online || !net.remotes.map.has(id)) this.dropRemote(id);
    }
  }
}
