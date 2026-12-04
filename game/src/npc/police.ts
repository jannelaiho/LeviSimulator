/**
 * The poliisi on the ground (render side of the wanted system, src/sim/wanted.ts): up to two vans with
 * blue lights drive to you (or to where you were last seen), two officers per van jump out and chase
 * you on foot shouting Finnish, slip on the ice, search around your last known position, wait outside
 * the door you hid behind (★★★), then walk back to the van and drive off.
 *
 * Purely visual + a few callbacks: onSeen (they can see the player), onCaught (tackled / grabbed),
 * onAssault (somebody flattened an officer). Orders come from the sim each frame (setOrders).
 * Vans are drawn through Vehicles (the first one as Vehicles.police, so the siren audio and beacons
 * follow it; the second as an extra).
 */
import * as THREE from "three";
import type { World } from "../types";
import { crashPose, idlePose, walkPose, stridePhase } from "./anim";
import { lodFor, unseen, type Body, type Ctx } from "./common";
import type { Brawl } from "./fight";
import { FEAT, newPose, type Look, type Pose } from "./rig";
import { angDiff, clamp, Rng } from "./rng";
import type { Vehicles } from "./vehicles";
import { GridNav } from "./nav";

type VanV = NonNullable<Vehicles["police"]>;

export interface PoliceOrders {
  /** a pursuit is on (chase or search) */
  active: boolean;
  stars: number;
  phase: "none" | "chase" | "search" | "lost";
  /** seconds since the poliisi last saw the player */
  unseen: number;
  /** last known position */
  lx: number;
  lz: number;
  /** door to stake out (player hiding indoors at ★★★) */
  door: { x: number; z: number } | null;
  /** player is driving: the drive pursuit (sim/vehicle.ts) takes over, officers stand down */
  driving: boolean;
  /** player flattened / tumbling: easy pickings */
  playerDown: boolean;
  /** 0..1 */
  drunk: number;
  /** drive pursuit -> foot: a van parks here and the officers bail out (consumed) */
  handoff: { x: number; z: number; yaw: number } | null;
  /** they just want a word: walk up, then onTalk (src/player/policeTalk.ts) instead of a tackle */
  talk?: boolean;
}

type OfficerMode = "ride" | "chase" | "search" | "wait" | "return";

interface Van {
  v: VanV;
  state: "arrive" | "parked" | "leave";
  t: number;
  stuckT: number;
  lastD: number;
  officers: Officer[];
  sirenT: number;
  /** road route to the goal (x,z pairs) and the waypoint being driven to */
  path: number[];
  wp: number;
  routeT: number;
  gx: number;
  gz: number;
  /** next line-of-sight check while arriving */
  losT?: number;
}

interface Officer extends Body {
  bestD?: number;
  /** grid-A* waypoints around buildings (src/npc/nav.ts) */
  nav?: number[] | null;
  navI?: number;
  navT?: number;
  navGX?: number;
  navGZ?: number;
  stuckT?: number;
  ghostT?: number;
  /** grabbing the player: seconds held (undefined = not grabbing). The arrest fires after GRAB_HOLD. */
  grabT?: number;
  /** closest this officer got to the player recently, and how long they've failed to close in (can't reach) */
  closeD?: number;
  blockT?: number;
  /** wall-following detour: seconds left and side (-1 / 1) */
  detT?: number;
  detDir?: number;
  look: Look;
  pose: Pose;
  van: Van;
  mode: OfficerMode;
  phase: number;
  spd: number;
  tx: number;
  tz: number;
  wanderT: number;
  touchT: number;
  shoutT: number;
  slipT: number;
  /** already reported as assaulted for the current fight */
  hit: boolean;
  side: number;
  seed: number;
}

/** Police positions for the minimap (rebuilt each frame). */
export const POLICE_BLIPS: { x: number; z: number; car: boolean }[] = [];

const RUN = 4.6; // the player sprints 6.5 m/s on a road: easy to outrun
const SEE_R = 120;
const MAX_VANS = 2;
/** grab: start within GRAB_R (after TOUCH_T in touch range), hold for GRAB_HOLD s, the player slips free past FREE_R */
const GRAB_R = 1.2;
const TOUCH_T = 0.9;
const GRAB_HOLD = 1.6;
const FREE_R = 2.6;
/** an officer who hasn't closed in on the player for this long can't reach them: stops counting as a lookout */
const UNREACH_T = 12;

const SHOUTS = ["Seis! Poliisi!", "Pysähdy!", "Seis tai… tai… SEIS!", "Poliisi! Seis!", "Älä juokse!", "Hei! Sinä siellä!", "Pysähdy heti!", "Me tiedetään missä sun hotelli on!", "Juokseminen on turhaa!"];
const SLIP = ["Hups!", "Voi pyhä sylvi!", "Liukasta!", "Perkele, jäätä!", "Voi rähmä!", "Auts!"];
const SEARCH = ["Missä se on?", "Se meni tuonne!", "Huhuu? Tule esiin!", "Tarkista lumikasat.", "Ei näy…", "Kahvi jäähtyy…"];
const WAIT = ["Me odotetaan.", "Kyllä se sieltä tulee.", "Termos on täynnä.", "Meillä on aikaa.", "Ovi on tässä. Me ollaan tässä."];
const GRAB = ["KIINNI!", "Sain sut!", "Nyt jäit kiinni!", "Käsi selän taakse!"];
const SLIPPED = ["Hups! Se pääsi irti!", "Perkele, liukas!", "Hei! Takaisin!"];
const GIVEUP = ["No, ei sitten.", "Kahville.", "Ensi kerralla!", "Paperitöitä…"];
const TALK_CALL = ["Hei! Hetkinen!", "Moi! A word, please?", "Ei hätää — just talking!", "Odota vähän! (Wait a sec!)", "Hei, sinä! Ei mitään vakavaa."];
const TALK_HI = ["Noniin. Mitäs täällä?", "Moi. So… what happened here?", "Iltaa. (Evening.) We had a call about you."];
const BAIL = ["SEIS! POLIISI!", "Pysähdy!", "Poliisi! Seis!"];

const NAVY = new THREE.Color("#1b2846");
const DARK = new THREE.Color("#141a2a");
const REFLECT = new THREE.Color("#dfe8ff");
const SKINS = ["#f3d2bd", "#eac0a2", "#dca587", "#f6dccb"].map((h) => new THREE.Color(h));
const HAIRS = ["#2a1c14", "#6b4a2e", "#d8b46a", "#9a9a9a"].map((h) => new THREE.Color(h));
const GLOVE = new THREE.Color("#111111");
const BOOT = new THREE.Color("#151515");
const VAN_WHITE = new THREE.Color("#f4f6f8");
const P = new THREE.Vector3();

function officerLook(r: Rng): Look {
  let feat = FEAT.REFLECT | FEAT.POCKETS | FEAT.GLOVE | FEAT.LACES | FEAT.HAIR | FEAT.STRIPE | FEAT.TWO_TONE;
  if (r.chance(0.35)) feat |= FEAT.MUSTACHE;
  if (r.chance(0.2)) feat |= FEAT.BEARD;
  return {
    jacket: NAVY, pants: DARK, hat: NAVY, glove: GLOVE, boot: BOOT, scarf: DARK, skin: r.pick(SKINS), gear: NAVY,
    hatType: 0, scale: r.range(0.97, 1.08), bulk: r.range(1.08, 1.18), accent: REFLECT, hair: r.pick(HAIRS),
    feat, mouth: FEAT.FLAT, stoop: 0, limb: r.range(1, 1.12), seed: r.next(),
  };
}

export class PoliceForce {
  private vans: Van[] = [];
  private rng: Rng;
  private orders: PoliceOrders = {
    active: false, stars: 0, phase: "none", unseen: 99, lx: 0, lz: 0, door: null, driving: false, playerDown: false, drunk: 0, handoff: null,
  };
  private seeT = 0;
  private spawnCd = 0;
  private probe = new THREE.Vector3();
  onSeen: ((x: number, z: number) => void) | null = null;
  onCaught: (() => void) | null = null;
  onAssault: (() => void) | null = null;
  /** an officer walked up for a chat (orders.talk); fired once per approach */
  onTalk: (() => void) | null = null;
  private talking = false;
  /** after an arrest: no second grab for a moment (the sim clears the pursuit on the next step) */
  private caughtCd = 0;
  /** an officer started grabbing the player (UI toast hook) */
  onGrab: (() => void) | null = null;
  private nav: GridNav;
  private frameNo = 0;

  constructor(private world: World, private vehicles: Vehicles, private brawl: Brawl, seed: number) {
    this.rng = new Rng(seed);
    this.nav = new GridNav(world, 0.45);
    vehicles.policeExternal = true;
  }

  setOrders(o: PoliceOrders): void {
    const h = o.handoff ?? this.orders.handoff;
    Object.assign(this.orders, o);
    this.orders.handoff = h;
  }

  /** Vans on their way / parked (not driving off). */
  get active(): boolean {
    return this.vans.some((v) => v.state !== "leave");
  }
  get vanCount(): number {
    return this.vans.length;
  }
  get officerCount(): number {
    let n = 0;
    for (const v of this.vans) for (const o of v.officers) if (o.mode !== "ride") n++;
    return n;
  }
  /** debug / tests: officers and vans */
  debug(): { vans: { x: number; z: number; state: string }[]; officers: { x: number; z: number; mode: string; fight: string | null; slip: boolean; grab: number | null; block: number }[] } {
    return {
      vans: this.vans.map((v) => ({ x: v.v.x, z: v.v.z, state: v.state })),
      officers: this.vans.flatMap((v) => v.officers.filter((o) => o.mode !== "ride").map((o) => ({ x: o.x, z: o.z, mode: o.mode, fight: o.fight?.mode ?? null, slip: o.slipT > 0, grab: o.grabT ?? null, block: o.blockT ?? 0 }))),
    };
  }

  isOfficer(b: Body | null | undefined): boolean {
    if (!b) return false;
    for (const v of this.vans) if ((v.officers as Body[]).includes(b)) return true;
    return false;
  }

  /** Spawn a van ~110 m from (x, z), on a road if there is one, or parked right there (handoff). */
  private spawnVan(c: Ctx, x: number, z: number, parkedYaw: number | null): void {
    const v: VanV = {
      active: true, x, y: 0, z, r: 2, h: 2.2, role: null, type: 6, cur: { r: 0, i: 0, dir: 1, t: 0 }, v: 0, vmax: 11, yaw: parkedYaw ?? 0, pitch: 0,
      color: VAN_WHITE, look: null, honkT: 0, stopT: 0, run: 0, s: 0,
    };
    if (parkedYaw === null) {
      const at = this.approach(x, z);
      v.x = at[0];
      v.z = at[1];
      v.yaw = Math.atan2(-(x - v.x), -(z - v.z));
      v.v = 6;
    }
    v.y = this.world.heightAt(v.x, v.z);
    const van: Van = { v, state: parkedYaw === null ? "arrive" : "parked", t: 0, stuckT: 0, lastD: 1e9, officers: [], sirenT: 0, path: [], wp: 0, routeT: 4, gx: x, gz: z };
    if (parkedYaw === null) this.reroute(van, x, z);
    for (let i = 0; i < 2; i++) {
      const o: Officer = {
        x: v.x, y: v.y, z: v.z, yaw: v.yaw, r: 0.36, h: 1.8, role: "police", kind: "patrol", drunk: 0, fight: null,
        look: officerLook(this.rng), pose: newPose(), van, mode: "ride", phase: this.rng.next() * 6, spd: 0, tx: v.x, tz: v.z,
        wanderT: 0, touchT: 0, shoutT: this.rng.range(0.5, 2), slipT: 0, hit: false, side: i === 0 ? -1 : 1, seed: this.rng.next() * 7,
      };
      van.officers.push(o);
    }
    this.vans.push(van);
    if (parkedYaw !== null) this.unload(c, van);
  }

  /**
   * Dijkstra over the road network (main roads + streets) outwards from the vertex nearest to (x, z),
   * limited to `radius`. Keys are road * 100000 + vertex. Null if there is no road near.
   */
  private roadTree(x: number, z: number, radius: number): { cost: Map<number, number>; prev: Map<number, number> } | null {
    const net = this.vehicles.net;
    const cur = net.nearest(x, z, 120);
    if (!cur) return null;
    const cost = new Map<number, number>();
    const prev = new Map<number, number>();
    const heap: [number, number][] = [];
    const push = (k: number, c: number, from: number) => {
      const old = cost.get(k);
      if (old !== undefined && old <= c) return;
      cost.set(k, c);
      prev.set(k, from);
      heap.push([c, k]);
      let i = heap.length - 1;
      while (i > 0) {
        const pi = (i - 1) >> 1;
        if (heap[pi][0] <= heap[i][0]) break;
        [heap[pi], heap[i]] = [heap[i], heap[pi]];
        i = pi;
      }
    };
    const pop = (): [number, number] => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    for (const i of [cur.i, cur.i + 1]) {
      const p = net.roads[cur.r].pts;
      if (i < net.roads[cur.r].n) push(cur.r * 100000 + i, Math.hypot(p[i * 2] - x, p[i * 2 + 1] - z), -1);
    }
    let guard = 0;
    while (heap.length && guard++ < 20000) {
      const [c, k] = pop();
      if (c > (cost.get(k) ?? Infinity)) continue;
      if (c > radius) break;
      const r = Math.floor(k / 100000), i = k % 100000;
      const road = net.roads[r];
      const p = road.pts;
      for (const j of [i - 1, i + 1]) {
        if (j < 0 || j >= road.n) continue;
        push(r * 100000 + j, c + Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]), k);
      }
      const node = road.node[i];
      if (node >= 0) {
        const l = net.links[node];
        for (let q = 0; q < l.length; q += 2) push(l[q] * 100000 + l[q + 1], c, k);
      }
    }
    return { cost, prev };
  }

  private vertex(k: number, out: number[]): void {
    const p = this.vehicles.net.roads[Math.floor(k / 100000)].pts;
    const i = k % 100000;
    out.push(p[i * 2], p[i * 2 + 1]);
  }

  /** Follow the tree from vertex k back to the root (the goal), as x,z pairs, then the goal itself. */
  private pathFrom(tree: { prev: Map<number, number> }, k: number, gx: number, gz: number): number[] {
    const out: number[] = [];
    let guard = 0;
    while (k >= 0 && guard++ < 5000) {
      this.vertex(k, out);
      k = tree.prev.get(k) ?? -1;
    }
    out.push(gx, gz);
    return out;
  }

  /** Where a van comes in from: a road vertex 110-200 m (by road) from the goal, preferring main roads. */
  private approach(x: number, z: number): [number, number] {
    const tree = this.roadTree(x, z, 260);
    if (tree) {
      let best = -1, bs = Infinity;
      for (const [k, c] of tree.cost) {
        if (c < 100 || c > 220) continue;
        const r = Math.floor(k / 100000), i = k % 100000;
        const p = this.vehicles.net.roads[r].pts;
        if (Math.hypot(p[i * 2] - x, p[i * 2 + 1] - z) < 60) continue;
        const sc = Math.abs(c - 140) + (this.vehicles.net.roads[r].kind === "main" ? 0 : 25) + this.rng.next() * 30;
        if (sc < bs) {
          bs = sc;
          best = k;
        }
      }
      if (best >= 0) {
        const out: number[] = [];
        this.vertex(best, out);
        return [out[0], out[1]];
      }
    }
    return [x + 70, z + 40];
  }

  /** Plan the van's route to (x, z) along the roads (straight line if there are none). */
  private reroute(van: Van, x: number, z: number): void {
    van.gx = x;
    van.gz = z;
    van.routeT = 4;
    van.wp = 0;
    const tree = this.roadTree(x, z, 400);
    const cur = tree ? this.vehicles.net.nearest(van.v.x, van.v.z, 40) : null;
    if (!tree || !cur) {
      van.path = [x, z];
      return;
    }
    // start from whichever end of the van's segment is cheaper
    const a = cur.r * 100000 + cur.i, b = cur.r * 100000 + cur.i + 1;
    const ca = tree.cost.get(a), cb = tree.cost.get(b);
    const k = ca === undefined ? (cb === undefined ? -1 : b) : cb === undefined || ca <= cb ? a : b;
    van.path = k >= 0 ? this.pathFrom(tree, k, x, z) : [x, z];
  }

  private unload(c: Ctx, van: Van): void {
    const v = van.v;
    van.state = "parked";
    v.v = 0;
    const rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
    for (const o of van.officers) {
      o.x = v.x + rx * o.side * 1.6;
      o.z = v.z + rz * o.side * 1.6;
      this.probe.set(o.x, 0, o.z);
      if (this.world.collide(this.probe, 0.4)) {
        o.x = this.probe.x;
        o.z = this.probe.z;
      }
      o.y = this.world.heightAt(o.x, o.z);
      o.mode = "chase";
      o.touchT = 0;
    }
    const o = van.officers[0];
    c.say(this.rng.pick(BAIL), o.x, o.y + o.h + 0.3, o.z, false);
  }

  update(c: Ctx): void {
    const o = this.orders;
    const dt = c.dt;
    POLICE_BLIPS.length = 0;
    if (dt <= 0) {
      this.publish(c);
      return;
    }
    this.spawnCd -= dt;
    this.caughtCd -= dt;
    this.frameNo++;
    if (!o.active || !o.talk) this.talking = false;
    else if (this.talking && this.nearestOfficer(c.px, c.pz) > 6) this.talking = false; // walked off before the chat opened: ask again
    const pursue = o.active && !o.driving;
    if (o.handoff) {
      if (pursue && this.vans.length < MAX_VANS + 1) this.spawnVan(c, o.handoff.x, o.handoff.z, o.handoff.yaw);
      o.handoff = null;
    }
    const want = pursue ? (o.stars >= 3 ? 2 : 1) : 0;
    let busy = 0;
    for (const v of this.vans) if (v.state !== "leave") busy++;
    if (busy < want && this.spawnCd <= 0 && (c.pmode !== "inside" || busy === 0)) {
      // the first van heads for the call; backup comes in towards the player
      this.spawnVan(c, busy === 0 ? o.lx : c.px, busy === 0 ? o.lz : c.pz, null);
      this.spawnCd = busy === 0 ? 6 : 10;
    }

    for (let i = this.vans.length - 1; i >= 0; i--) {
      const van = this.vans[i];
      van.t += dt;
      this.updateVan(c, van, pursue);
      for (const of of van.officers) this.updateOfficer(c, of, pursue);
      // gone only when nobody sees it go (or it's far / it's been ages)
      if (van.state === "leave" && van.officers.every((q) => q.mode === "ride") && (Math.hypot(van.v.x - c.px, van.v.z - c.pz) > 230 || (van.t > 8 && unseen(c, van.v.x, van.v.y ?? 0, van.v.z)) || van.t > 120)) this.vans.splice(i, 1);
    }

    // can they see the player?
    this.seeT -= dt;
    if (this.seeT <= 0 && pursue) {
      this.seeT = 0.2;
      if (this.canSee(c)) this.onSeen?.(c.px, c.pz);
    }
    this.publish(c);
  }

  /** Vehicles.police = the lead van (siren audio + beacons), the rest drawn as extras. Minimap blips. */
  private publish(c: Ctx): void {
    let lead: Van | null = null;
    for (const v of this.vans) if (v.state !== "leave" && !lead) lead = v;
    if (!lead && this.vans.length) lead = this.vans[0];
    this.vehicles.police = lead ? lead.v : null;
    for (const v of this.vans) {
      if (v !== lead) this.vehicles.drawExtra(6, v.v.x, v.v.y, v.v.z, v.v.yaw, v.v.pitch, v.v.color);
      POLICE_BLIPS.push({ x: v.v.x, z: v.v.z, car: true });
      for (const of of v.officers) if (of.mode !== "ride") POLICE_BLIPS.push({ x: of.x, z: of.z, car: false });
    }
    void c;
  }

  private canSee(c: Ctx): boolean {
    if (c.pmode === "inside" || c.pmode === "lift" || c.pmode === "drive") return false;
    for (const van of this.vans) {
      if (van.state === "leave") continue;
      const obs: { x: number; z: number; y: number }[] = van.state === "arrive" ? [van.v] : [];
      for (const of of van.officers) {
        if (of.mode === "ride" || of.mode === "return" || of.slipT > 0 || (of.fight && of.fight.mode === "down")) continue;
        // can't reach the player (walls, outran them): they stop reporting, so the pursuit fades to a search
        if ((of.blockT ?? 0) > UNREACH_T && Math.hypot(of.x - c.px, of.z - c.pz) > 3) continue;
        obs.push(of);
      }
      for (const b of obs) {
        const d = Math.hypot(b.x - c.px, b.z - c.pz);
        if (d < 3) return true; // right next to you
        if (d < SEE_R && this.los(b.x, b.z, c.px, c.pz, d)) return true;
      }
    }
    return false;
  }

  /** Line of sight at street level: no building footprint in between (sampled every 4 m). */
  private los(ax: number, az: number, bx: number, bz: number, d: number): boolean {
    const n = Math.ceil(d / 4);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      this.probe.set(ax + (bx - ax) * t, 0, az + (bz - az) * t);
      if (this.world.collide(this.probe, 0.2)) return false;
    }
    return true;
  }

  private leave(van: Van): void {
    van.state = "leave";
    van.t = 0;
    // reverse the arrival route (minus the off-road bit to the goal)
    const p = van.path;
    const out: number[] = [];
    for (let i = p.length / 2 - 2; i >= 0; i--) out.push(p[i * 2], p[i * 2 + 1]);
    van.path = out;
    van.wp = 0;
  }

  private updateVan(c: Ctx, van: Van, pursue: boolean): void {
    const v = van.v;
    const dt = c.dt;
    const o = this.orders;
    if (van.state === "parked") {
      if (!pursue || van.officers.every((q) => q.mode === "ride")) {
        if (van.officers.every((q) => q.mode === "ride")) this.leave(van);
      }
      return;
    }
    let tx: number, tz: number;
    if (van.state === "leave") {
      // back the way we came, then away from the player
      while (van.wp < van.path.length / 2 && Math.hypot(van.path[van.wp * 2] - v.x, van.path[van.wp * 2 + 1] - v.z) < 6) van.wp++;
      if (van.wp < van.path.length / 2) {
        tx = van.path[van.wp * 2];
        tz = van.path[van.wp * 2 + 1];
      } else {
        tx = v.x + (v.x - c.px);
        tz = v.z + (v.z - c.pz);
      }
      v.v = Math.min(10, v.v + 3 * dt);
    } else {
      const seenNow = o.unseen < 2;
      const gx = seenNow ? c.px : o.lx;
      const gz = seenNow ? c.pz : o.lz;
      van.routeT -= dt;
      if (van.routeT <= 0 && Math.hypot(gx - van.gx, gz - van.gz) > 25) this.reroute(van, gx, gz);
      // next waypoint (skip the ones we've reached)
      while (van.wp < van.path.length / 2 - 1 && Math.hypot(van.path[van.wp * 2] - v.x, van.path[van.wp * 2 + 1] - v.z) < 6) van.wp++;
      const last = van.wp >= van.path.length / 2 - 1;
      tx = last ? gx : van.path[van.wp * 2];
      tz = last ? gz : van.path[van.wp * 2 + 1];
      const d = Math.hypot(gx - v.x, gz - v.z);
      const want = !pursue ? 0 : d < 30 ? 5 : v.vmax;
      v.v += clamp(want - v.v, -8 * dt, 3 * dt);
      // no progress towards the goal for a while (blocked, circling) counts as stuck too
      if (d < van.lastD - 1) {
        van.lastD = d;
        van.stuckT = 0;
      } else van.stuckT += dt * (v.v < 2 ? 1.5 : 0.6);
      // park as soon as the officers have a clear line to the player (no pocket behind the van)
      if (pursue && d < 40 && d > 14) {
        van.losT = (van.losT ?? 0) - dt;
        if (van.losT <= 0) {
          van.losT = 0.5;
          if (this.nav.clear(v.x, v.z, gx, gz, 0.4)) {
            this.unload(c, van);
            return;
          }
        }
      }
      if (pursue && (d < 14 || van.stuckT > (d < 45 ? 1.5 : 4) || van.t > 45)) {
        this.unload(c, van);
        return;
      }
      if (!pursue) this.leave(van);
      van.sirenT -= dt;
      if (van.sirenT <= 0 && Math.hypot(v.x - c.px, v.z - c.pz) < 140) {
        van.sirenT = 3;
        c.say("NII-NAU NII-NAU!", v.x, v.y + 3.2, v.z, true);
      }
    }
    // steer: head for the waypoint; off the roads, try a few angles if something is in the way
    const ty = Math.atan2(-(tx - v.x), -(tz - v.z));
    let pickYaw = ty;
    const onRoad = this.world.isOnRoad(v.x, v.z);
    if (Math.abs(angDiff(v.yaw, ty)) > 0.8) v.v = Math.min(v.v, 5); // slow for corners
    for (const off of onRoad ? [] : [0, 0.45, -0.45, 0.9, -0.9, 1.4, -1.4, 2.0, -2.0]) {
      const a = ty + off;
      this.probe.set(v.x - Math.sin(a) * 7, 0, v.z - Math.cos(a) * 7);
      if (!this.world.collide(this.probe, 1.8)) {
        pickYaw = a;
        break;
      }
    }
    v.yaw += angDiff(v.yaw, pickYaw) * Math.min(1, dt * 2.5);
    v.x += -Math.sin(v.yaw) * v.v * dt;
    v.z += -Math.cos(v.yaw) * v.v * dt;
    this.probe.set(v.x, 0, v.z);
    if (this.world.collide(this.probe, onRoad ? 1.0 : 1.6)) {
      v.x = this.probe.x;
      v.z = this.probe.z;
      v.v *= 0.9;
    }
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const fy = this.world.heightAt(v.x + fx * 2.5, v.z + fz * 2.5), by = this.world.heightAt(v.x - fx * 2.5, v.z - fz * 2.5);
    v.y = (fy + by) / 2;
    v.pitch = Math.atan2(fy - by, 5);
    for (const of of van.officers) if (of.mode === "ride") {
      of.x = v.x;
      of.z = v.z;
      of.y = v.y;
    }
  }

  private updateOfficer(c: Ctx, of: Officer, pursue: boolean): void {
    if (of.mode === "ride") return;
    const o = this.orders;
    const dt = c.dt;
    const f = of.fight;
    if (f) {
      // the brawl system moves / poses them; report the assault once
      of.grabT = undefined; // punched / shoved off: they let go
      if (!of.hit && (f.mode === "stagger" || f.mode === "down" || f.mode === "air")) {
        of.hit = true;
        this.onAssault?.();
      }
      c.bodies.push(of);
      return;
    }
    of.hit = false;
    // what to do
    let mode: OfficerMode;
    if (!pursue) mode = "return";
    else if (o.door && o.stars >= 3) mode = "wait";
    else if (o.phase === "chase") mode = "chase";
    else mode = "search";
    if (mode === "return" && of.mode !== "return") {
      if (this.rng.chance(0.5)) c.say(this.rng.pick(GIVEUP), of.x, of.y + of.h + 0.3, of.z, true);
    }
    of.mode = mode;

    const dx = c.px - of.x, dz = c.pz - of.z;
    const dp = Math.hypot(dx, dz) || 1e-3;
    // only a player out in the open, at the officer's level, can be grabbed
    const canGrab = c.pmode !== "inside" && c.pmode !== "lift" && c.pmode !== "drive" && Math.abs(c.py - of.y) < 1.6;
    if (!pursue) {
      of.closeD = undefined;
      of.blockT = 0;
    }
    // the grab: an officer has hold of the player. Hang on for GRAB_HOLD s (arms out, at the player's
    // side), then the arrest. Get more than FREE_R away (sprint, punch them) and you wriggle free.
    if (of.grabT !== undefined) {
      if (mode !== "chase" || o.talk || !canGrab || dp > FREE_R || of.slipT > 0) {
        of.grabT = undefined;
        of.touchT = 0;
        if (mode === "chase") c.say(this.rng.pick(SLIPPED), of.x, of.y + of.h + 0.3, of.z, false);
      } else {
        of.grabT += dt;
        if (dp > 0.6) {
          const st = Math.min(dp - 0.6, RUN * 1.3 * dt);
          of.x += (dx / dp) * st;
          of.z += (dz / dp) * st;
        }
        of.yaw += angDiff(of.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 10);
        of.spd = 0;
        of.y = this.world.heightAt(of.x, of.z);
        if (of.grabT >= GRAB_HOLD && this.caughtCd <= 0) {
          this.caughtCd = 4;
          for (const v of this.vans) for (const q of v.officers) {
            q.grabT = undefined;
            q.touchT = 0;
          }
          this.onCaught?.();
        }
        c.bodies.push(of);
        c.obstacles.push(of.x, of.z);
        return;
      }
    }
    let speed = 0;
    if (of.slipT > 0) {
      of.slipT -= dt;
      of.spd *= Math.exp(-3 * dt);
      speed = of.spd;
    } else {
      switch (mode) {
        case "chase": {
          const seenNow = o.unseen < 1.5;
          of.tx = seenNow ? c.px : o.lx;
          of.tz = seenNow ? c.pz : o.lz;
          speed = RUN * (1 + 0.25 * o.drunk) * (this.world.isOnRoad(of.x, of.z) ? 1 : 0.85);
          if (!seenNow && Math.hypot(of.tx - of.x, of.tz - of.z) < 3) speed = 0;
          if (o.talk) {
            // they just want a word: stroll over, stop at arm's length, have a chat
            speed = dp > 2 ? (dp > 12 ? 4 : 2.6) : 0;
            if (canGrab && dp < 2.1 && !this.talking) {
              this.talking = true;
              c.say(this.rng.pick(TALK_HI), of.x, of.y + of.h + 0.3, of.z, false);
              this.onTalk?.();
            }
            of.shoutT -= dt;
            if (of.shoutT <= 0 && dp < 40 && dp > 4) {
              of.shoutT = this.rng.range(3.5, 6);
              c.say(this.rng.pick(TALK_CALL), of.x, of.y + of.h + 0.3, of.z, true);
            }
            break;
          }
          // grab: stay in touch range for a moment, or the player is lying in the snow. Only with a clear
          // line to the player (never through a wall) and never mid-"shortcut"; the arrest itself waits
          // for the grab to hold (above).
          if (canGrab && dp < GRAB_R) of.touchT += dt;
          else of.touchT = Math.max(0, of.touchT - dt * 0.5);
          if (canGrab && this.caughtCd <= 0 && (of.touchT > TOUCH_T || (o.playerDown && dp < 2.3)) && (of.ghostT ?? 0) <= 0
            && !this.grabbing() && this.nav.clear(of.x, of.z, c.px, c.pz, 0.15)) {
            of.touchT = 0;
            of.grabT = 0;
            c.say(this.rng.pick(GRAB), of.x, of.y + of.h + 0.3, of.z, false);
            this.onGrab?.();
          }
          of.shoutT -= dt;
          if (of.shoutT <= 0 && dp < 45) {
            of.shoutT = this.rng.range(2.5, 4.5);
            c.say(this.rng.pick(SHOUTS), of.x, of.y + of.h + 0.3, of.z, true);
          }
          // the ice in Sirkka is legendary
          if (speed > 4 && dp > 3 && this.rng.chance(0.045 * dt * (this.world.isOnRoad(of.x, of.z) ? 1.6 : 0.8))) {
            of.slipT = 1.5;
            of.spd = speed;
            c.say(this.rng.pick(SLIP), of.x, of.y + of.h + 0.3, of.z, true);
          }
          break;
        }
        case "search": {
          of.wanderT -= dt;
          if (of.wanderT <= 0 || Math.hypot(of.tx - of.x, of.tz - of.z) < 1.5) {
            const a = this.rng.next() * Math.PI * 2, r = this.rng.range(4, 26);
            of.tx = o.lx + Math.cos(a) * r;
            of.tz = o.lz + Math.sin(a) * r;
            of.wanderT = this.rng.range(4, 8);
            if (this.rng.chance(0.4)) c.say(this.rng.pick(SEARCH), of.x, of.y + of.h + 0.3, of.z, true);
          }
          speed = Math.hypot(of.tx - of.x, of.tz - of.z) > 1.5 ? 2.4 : 0;
          break;
        }
        case "wait": {
          const door = o.door!;
          of.tx = door.x + of.side * 2.2;
          of.tz = door.z + 2.5;
          speed = Math.hypot(of.tx - of.x, of.tz - of.z) > 1 ? 3.2 : 0;
          of.shoutT -= dt;
          if (of.shoutT <= 0) {
            of.shoutT = this.rng.range(7, 12);
            if (Math.hypot(of.x - c.cam.x, of.z - c.cam.z) < 80) c.say(this.rng.pick(WAIT), of.x, of.y + of.h + 0.3, of.z, true);
          }
          break;
        }
        case "return": {
          const v = of.van.v;
          of.tx = v.x;
          of.tz = v.z;
          const d = Math.hypot(v.x - of.x, v.z - of.z);
          if (d < 2.6 || (d > 60 && Math.hypot(of.x - c.cam.x, of.z - c.cam.z) > 120)) {
            of.mode = "ride";
            return;
          }
          speed = 3;
          break;
        }
        default:
          break;
      }
      of.spd += clamp(speed - of.spd, -10 * dt, 6 * dt);
      speed = of.spd;
    }
    // around buildings: steer for the next A* waypoint when the straight line is blocked (src/npc/nav.ts)
    const [sx, sz] = this.steer(of, dt);
    let mx = sx - of.x, mz = sz - of.z;
    const ml = Math.hypot(mx, mz);
    const x0 = of.x, z0 = of.z;
    let step = 0;
    if (ml > 0.3 && speed > 0.05) {
      step = Math.min(ml, speed * dt);
      of.x += (mx / ml) * step;
      of.z += (mz / ml) * step;
      if (of.slipT <= 0) of.yaw += angDiff(of.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 10);
    } else if (mode === "chase" || mode === "wait") of.yaw += angDiff(of.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 5);
    // last resort (no path at all, e.g. boxed in by the van and a wall): a brief "shortcut through the yard"
    const dTarget = Math.hypot(of.tx - of.x, of.tz - of.z);
    if (of.bestD !== undefined) of.bestD += dt * 1.5; // the target moves; don't hold on to an old best forever
    if (step > 0 && dTarget < (of.bestD ?? 1e9) - 0.5) {
      of.bestD = dTarget;
      of.stuckT = 0;
    } else if (step > 0) of.stuckT = (of.stuckT ?? 0) + dt;
    // (never right next to the player: no officer pops out of a wall to grab you)
    if ((of.stuckT ?? 0) > 5 && dp > 20) {
      of.ghostT = 1.2;
      of.stuckT = 0;
      of.bestD = dTarget;
      of.navT = 0;
    }
    if ((of.ghostT ?? 0) > 0) of.ghostT! -= dt;
    this.probe.set(of.x, 0, of.z);
    if ((of.ghostT ?? 0) <= 0 && this.world.collide(this.probe, of.r)) {
      of.x = this.probe.x;
      of.z = this.probe.z;
      if (step > 0 && Math.hypot(of.x - x0, of.z - z0) < step * 0.35) of.navT = Math.min(of.navT ?? 0, 0.2); // blocked: replan soon
    }
    of.y = this.world.heightAt(of.x, of.z);
    // can they actually get to the player? Not closing in for UNREACH_T s (walls, a fence of buildings,
    // simply outrun) = they stop counting as a lookout (canSee) and the pursuit fades to a search / gives up.
    if (mode === "chase") {
      const d = Math.hypot(c.px - of.x, c.pz - of.z);
      if (of.closeD === undefined || d < of.closeD - 0.5) {
        of.closeD = d;
        of.blockT = 0;
      } else {
        of.blockT = (of.blockT ?? 0) + dt;
        of.closeD += dt * 0.3;
      }
    }
    of.phase += stridePhase(dt * speed, speed); // distance-driven walk cycle (src/npc/anim.ts)
    c.bodies.push(of);
    c.obstacles.push(of.x, of.z);
  }

  private grabbing(): boolean {
    for (const v of this.vans) for (const q of v.officers) if (q.grabT !== undefined) return true;
    return false;
  }

  /** Distance from (x, z) to the nearest officer on foot (Infinity if none). */
  nearestOfficer(x: number, z: number): number {
    let best = Infinity;
    for (const v of this.vans) for (const q of v.officers) if (q.mode !== "ride") best = Math.min(best, Math.hypot(q.x - x, q.z - z));
    return best;
  }

  /** Where to walk this frame: straight at the target if the line is clear, else along an A* path. */
  private steer(of: Officer, dt: number): [number, number] {
    const tx = of.tx, tz = of.tz;
    if (Math.hypot(tx - of.x, tz - of.z) < 1.5) {
      of.nav = null;
      return [tx, tz];
    }
    of.navT = (of.navT ?? 0) - dt;
    if (of.navT <= 0) {
      of.navT = of.nav ? 1.2 : 0.4;
      if (this.nav.clear(of.x, of.z, tx, tz, of.r * 0.8)) of.nav = null;
      else if (!of.nav || Math.hypot(tx - (of.navGX ?? 1e9), tz - (of.navGZ ?? 1e9)) > 4 || of.navT === 1.2) {
        const path = this.nav.path(of.x, of.z, tx, tz, this.frameNo);
        if (path) {
          of.nav = path;
          of.navI = 0;
          of.navGX = tx;
          of.navGZ = tz;
          of.navT = 1.2;
        } else of.navT = 0.15; // over budget this frame: try again shortly
      }
    }
    const w = of.nav;
    if (!w) return [tx, tz];
    let i = of.navI ?? 0;
    while (i < w.length / 2 && Math.hypot(w[i * 2] - of.x, w[i * 2 + 1] - of.z) < 0.9) i++;
    // string pulling: skip a waypoint when the next one is in plain view
    if (i + 1 < w.length / 2 && this.nav.clear(of.x, of.z, w[i * 2 + 2], w[i * 2 + 3], of.r * 0.8)) i++;
    of.navI = i;
    if (i >= w.length / 2) {
      of.nav = null;
      return [tx, tz];
    }
    return [w[i * 2], w[i * 2 + 1]];
  }

  render(c: Ctx): void {
    for (const van of this.vans) {
      for (const of of van.officers) {
        if (of.mode === "ride") continue;
        const lod = lodFor(c, of.x, of.y, of.z);
        if (lod < 0) continue;
        const p = of.pose;
        if (of.fight && this.brawl.pose(of, p, c.time)) {
          // brawl pose
        } else if (of.grabT !== undefined) {
          // both hands on the player's arm
          idlePose(p, c.time, 3, of.seed);
          p.shL = p.shR = 1.35;
          p.elbowL = p.elbowR = 0.35;
          p.torsoPitch = 0.2;
          p.expr = 1;
        } else if (of.slipT > 0) {
          crashPose(p, 1, c.time, of.slipT > 0.6 ? 1 : 0.3);
        } else if (of.spd > 0.3) {
          walkPose(p, of.phase, of.spd);
          if (of.mode === "chase" && of.spd > 4) {
            // one arm pointing at the player: "SEIS!"
            p.shR = 1.5;
            p.elbowR = 0.1;
            p.expr = 1;
          }
        } else idlePose(p, c.time, of.mode === "wait" ? 2 : 3, of.seed);
        P.set(of.x, of.y, of.z);
        c.batch.add(P.x, P.y, P.z, of.yaw, p, of.look, lod);
      }
    }
  }
}
