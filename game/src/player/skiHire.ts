/**
 * (skis) Getting skis without the hunt.
 *
 *  1. SkiBuddy rental huts: a shipping-container hut with a counter, a clerk and a ski rack at every main lift base
 *     (one per cluster of chairlift / gondola bottoms: Front Slope, Glacier Express, Gondoli 2000, Levi Six, Levi West,
 *     Levi South) and at the cross-country start. Placed after load on open ground near the bottom stations, clear of
 *     buildings (+ yards), roads, lift lines / stations, XC tracks, props and trees, preferring spots off the pistes.
 *     E at the counter: downhill skis + lift pass (+ XC skis at the XC hut and the Front Slope), or a cheap re-issue of
 *     lost rental skis. On the minimap (near) and the trail map (M) with a ski icon (src/ui/skiPois.ts).
 *  2. SkiBuddy, the phone app (6): a courier on a snowmobile brings rental skis (+ a lift pass) to where you are for a
 *     delivery fee, like a taxi. It spawns out of view (npc/common.ts spawnHidden), drives up, the courier gets off,
 *     hands over the bag (sim command "skiHire" deliver: pay + skis, sim/skiHire.ts) and leaves, despawning unseen.
 *     Indoors / on a lift / deep off-road: it meets you at the nearest reachable spot (venue door, top station, the
 *     nearest road / piste / XC track) with a waypoint (EventSystem.skiTarget). 20-40 s of game time door to door.
 *  3. Multiplayer: other players see the courier and the handover. The courier's pose rides on the quest relay
 *     (net.sendQuest "prog", qid "skibuddy", 1 Hz; "done" when it's gone): no server or protocol change.
 *
 * main.ts: const skiHire = new SkiHire({...}); skiHire.update(dt) after npcs.update; pickEntry → skiHire.onPick(e);
 * phone.skiApp = skiHire.phoneApp().
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Command, SimState } from "../sim";
import { hourOfDay } from "../sim";
import type { MenuEntry } from "../sim/items";
import { deliveryQuote, REISSUE_FEE, SKI_LABEL, skiHireMenu, type SkiKind } from "../sim/skiHire";
import { xcNet, type XcHit } from "../sim/xcTrack";
import { XC_ENABLED } from "../flags";
import type { Pt } from "../types";
import type { loadWorld } from "../world";
import type { NpcSystem } from "../npc";
import type { Net } from "../net";
import type { InteriorSystem } from "../interiors";
import type { EventSystem } from "../events";
import { registerAction, PRIORITY, currentViewYaw } from "./actions";
import { COUNTER_LEAN_M, COUNTER_REACH_M, interactionSpots, makeSpot, SpotReach, type InteractionSpot, ANY_FACING } from "../world/spots";
import { spawnHidden, unseen, lodFor, type Ctx } from "../npc/common";
import { makeLook } from "../npc/look";
import { newPose, type Look, type Pose } from "../npc/rig";
import { Rng } from "../npc/rng";
import { idlePose, walkPose, skisOnShoulder } from "../npc/anim";
import { sledRidePose, SLED_ANCHOR } from "./ridePose";
import { makeVehicleModel, setModelLights, disposeModel, type VehicleModel } from "../drive/models";
import { SKI_POIS, skiCourier } from "../ui/skiPois";
import { takeSpot } from "../world/takenSpots";

type GameWorld = Awaited<ReturnType<typeof loadWorld>>;

export interface SkiHireOptions {
  scene: THREE.Scene;
  world: GameWorld;
  npcs: NpcSystem;
  net: Net;
  interiors: InteriorSystem;
  events: EventSystem;
  commands: Command[];
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  /** open a counter on the choice wheel (main.ts openCounter + pickEntry; "skihire:*" actions come back through onPick).
   *  rows runs again after each purchase; keep false closes it */
  openCounter: (title: string, idle: string, line: string, rows: () => MenuEntry[], keep: () => boolean) => void;
}

export interface Hut {
  x: number;
  z: number;
  /** the counter faces local +z: (sin yaw, cos yaw) */
  yaw: number;
  y: number;
  name: string;
  xc: boolean;
}

const QID = "skibuddy";
const BRAND = "#13a3c9";
/** metres from the hut centre to the counter's edge, and half the counter's width (hutGeometry) */
const HUT_COUNTER_M = 1.5;
const HUT_COUNTER_HALF = 2.2;
/** half the width a customer is served from: the hatch is 3 m wide */
const HUT_SERVE_HALF = 1.9;
const PHASES = ["prep", "drive", "wait", "hand", "leave"] as const;
type Phase = (typeof PHASES)[number];

const CLERK_LINES = [
  "\"Boot size? Don't say 'big'. Everyone says 'big'.\"",
  '"Skis, poles, pass. The holy trinity. Card or card?"',
  "\"Rental's for the whole trip. Lose them, we'll give you another pair. We're used to it.\"",
  '"You smell like glögi. That\'s fine. Everyone smells like glögi."',
];
const COURIER_LINES = [
  '"SkiBuddy! Skis, poles, the works. Sign with your mitten."',
  '"Delivery! Try not to lose these ones, yeah?"',
  '"Here you go. Five stars, or I tell everyone about your boots."',
  '"Fresh from the hut. Still cold. Everything is still cold."',
];

// ---------------------------------------------------------------- geometry helpers
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3(1, 1, 1);

function part(w: number, h: number, d: number, x: number, y: number, z: number, color: string, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s);
  g.applyMatrix4(_m);
  const c = new THREE.Color(color);
  const n = g.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.deleteAttribute("uv");
  return g;
}

let signTex: THREE.CanvasTexture | null = null;
function signTexture(): THREE.CanvasTexture {
  if (signTex) return signTex;
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 96;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#f4f1e8";
  c.fillRect(0, 0, 512, 96);
  c.fillStyle = BRAND;
  c.fillRect(0, 0, 112, 96);
  // crossed skis logo
  c.strokeStyle = "#fff";
  c.lineWidth = 9;
  c.lineCap = "round";
  c.beginPath();
  c.moveTo(28, 78);
  c.lineTo(84, 18);
  c.moveTo(84, 78);
  c.lineTo(28, 18);
  c.stroke();
  c.fillStyle = "#11161c";
  c.font = "700 50px 'DIN Condensed', 'Bahnschrift', 'Arial Narrow', sans-serif";
  c.textBaseline = "middle";
  c.fillText("SKIBUDDY", 128, 36);
  c.fillStyle = "#1d6f86";
  c.font = "600 26px 'DIN Condensed', 'Bahnschrift', 'Arial Narrow', sans-serif";
  c.fillText("SKI HIRE · LIFT PASSES · RE-ISSUE", 130, 74);
  signTex = new THREE.CanvasTexture(cv);
  signTex.colorSpace = THREE.SRGBColorSpace;
  signTex.anisotropy = 4;
  return signTex;
}

/** The hut in its own frame: counter / window on +z, ski rack on +x. Body extends below 0 so slopes don't show a gap. */
function hutGeometry(): THREE.BufferGeometry {
  const T = BRAND,
    W = "#f4f1e8",
    D = "#2b3036",
    WOOD = "#6b4a2e",
    SNOW = "#eef3fa";
  const g: THREE.BufferGeometry[] = [];
  g.push(part(6.0, 3.9, 2.44, 0, 0.65, 0, T)); // container body (y -1.3 .. 2.6)
  g.push(part(6.04, 0.28, 2.48, 0, 2.2, 0, W)); // white stripe
  for (let i = -5; i <= 5; i++) g.push(part(0.06, 2.3, 0.04, i * 0.55, 1.25, -1.24, "#0f8aa8")); // back ribs
  for (const i of [-5, -4, -3, 3, 4, 5]) g.push(part(0.06, 2.3, 0.04, i * 0.55, 1.25, 1.24, "#0f8aa8")); // front ribs beside the hatch
  g.push(part(0.08, 2.6, 2.5, -3.0, 1.3, 0, "#0f8aa8")); // end frames
  g.push(part(0.08, 2.6, 2.5, 3.0, 1.3, 0, "#0f8aa8"));
  g.push(part(3.1, 1.15, 0.06, 0, 1.6, 1.21, D)); // hatch opening (dark)
  g.push(part(3.4, 0.1, 0.55, 0, 1.02, 1.45, WOOD)); // counter
  g.push(part(3.7, 0.07, 1.15, 0, 2.38, 1.72, W, 0.32)); // awning
  g.push(part(0.07, 1.0, 0.07, -1.75, 2.0, 2.18, D, 0.32));
  g.push(part(0.07, 1.0, 0.07, 1.75, 2.0, 2.18, D, 0.32));
  g.push(part(6.2, 0.26, 2.62, 0, 2.72, 0, SNOW)); // snow on the roof
  g.push(part(3.75, 0.08, 1.15, 0, 2.43, 1.72, SNOW, 0.32)); // snow on the awning
  // roof sign frame (the texture quad is separate)
  g.push(part(4.3, 0.9, 0.1, 0, 3.35, 0.2, D));
  g.push(part(0.08, 0.7, 0.08, -1.9, 2.95, 0.2, D));
  g.push(part(0.08, 0.7, 0.08, 1.9, 2.95, 0.2, D));
  // ski rack on the +x end: two posts, a bar, five pairs leaning on it
  g.push(part(0.08, 1.3, 0.08, 3.5, 0.65, -0.9, D));
  g.push(part(0.08, 1.3, 0.08, 3.5, 0.65, 0.9, D));
  g.push(part(0.08, 0.08, 1.95, 3.5, 1.25, 0, D));
  const ski = ["#e0262b", "#f2c200", "#1f5fd1", "#2bb673", "#ff6a00"];
  for (let k = 0; k < 5; k++) {
    const z = -0.75 + k * 0.37;
    g.push(part(0.09, 1.75, 0.025, 3.75, 0.85, z - 0.05, ski[k], 0, 0, 0.28));
    g.push(part(0.09, 1.75, 0.025, 3.75, 0.85, z + 0.05, ski[k], 0, 0, 0.28));
    g.push(part(0.02, 1.25, 0.02, 3.62, 0.62, z + 0.12, "#c9ced4", 0, 0, 0.2)); // pole
  }
  // a flag pole with a small banner on the -x end
  g.push(part(0.06, 4.2, 0.06, -3.4, 2.1, 1.0, "#c9ced4"));
  g.push(part(0.04, 0.6, 0.9, -3.4, 3.8, 1.5, T));
  const m = mergeGeometries(g, false)!;
  for (const q of g) q.dispose();
  m.computeVertexNormals();
  return m;
}

// ---------------------------------------------------------------- courier state

interface Courier {
  phase: Phase;
  t: number;
  total: number;
  kind: SkiKind;
  pass: boolean;
  fee: number;
  prep: number;
  from: string;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  tx: number;
  tz: number;
  /** target = the player (else a meeting point) */
  direct: boolean;
  where: string;
  spawnT: number;
  stuckT: number;
  lastX: number;
  lastZ: number;
  detour: number;
  detourT: number;
  sendT: number;
  retargetT: number;
  paid: boolean;
  said: boolean;
  handT: number;
  tryT: number;
  // rider
  riderOn: boolean;
  rx: number;
  rz: number;
  ryaw: number;
  rphase: number;
  rspeed: number;
  shown: boolean;
}

interface RemoteCourier {
  x: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  tyaw: number;
  rx: number;
  rz: number;
  trx: number;
  trz: number;
  riderOn: boolean;
  phase: number;
  speed: number;
  last: number;
  done: boolean;
  shown: boolean;
  said: boolean;
  rphase: number;
  model: VehicleModel | null;
  look: Look;
  nick: string;
}

const POS = new THREE.Vector3();
/** Ground round a hut left free of doors' and counters' zones, and of what is placed after it (m). */
const HUT_CLEAR_M = 4;
const HIT: XcHit = { trail: 0, seg: 0, u: 0, s: 0, tx: 0, tz: 0, hw: 0, uc: 0, wide: false, lit: false, lane: 0, curv: 0 };
const now = () => performance.now();

/**
 * Where the rental huts stand: one at every main lift base and one at the cross-country start, on flat free ground
 * clear of buildings, roads, lifts, tracks, props and doors. Makes each hut solid and keeps its counter's queue
 * clear for what is placed later (world.keepClear). Deterministic: every player gets the same huts.
 */
export function placeHuts(w: GameWorld): Hut[] {
  const huts: Hut[] = [];
  const f = w.features;
  const P = w.placement;
  const half = w.meta.size / 2 - 80;
  const lifts = f.lifts.filter((l) => l.points.length >= 2);
  const downhill = f.pistes.filter((p) => (p.type === "downhill" || p.type === "snow_park" || p.type === "sled") && p.points.length >= 2);
  const net = XC_ENABLED ? xcNet(f) : null;
  const segD = (x: number, z: number, a: Pt, b: Pt): number => {
    const ux = b[0] - a[0],
      uz = b[1] - a[1];
    const L = ux * ux + uz * uz || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ux + (z - a[1]) * uz) / L));
    return Math.hypot(x - a[0] - ux * t, z - a[1] - uz * t);
  };
  const inPoly = (x: number, z: number, pts: Pt[]): boolean => {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, zi] = pts[i],
        [xj, zj] = pts[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  const used: Hut[] = [];
  /** hard rules: never on buildings, roads, lift lines / stations, XC tracks, props or trees; never steep */
  const hard = (x: number, z: number): boolean => {
    if (Math.abs(x) > half || Math.abs(z) > half) return false;
    if (P) {
      if (P.nearBuilding(x, z, 6)) return false;
      if (P.roadEdge(x, z) < 7) return false;
      if (P.occHit(x, z, 4.6)) return false;
      if (P.obstacleNear(x, z, 4.4)) return false;
    }
    if (w.isOnRoad(x, z)) return false;
    if (w.keepClear.hit(x, z, HUT_CLEAR_M)) return false;
    POS.set(x, 0, z);
    if (w.collide(POS, 4)) return false;
    for (const l of lifts) {
      for (let i = 1; i < l.points.length; i++) if (segD(x, z, l.points[i - 1], l.points[i]) < 10) return false;
      for (const q of [l.points[0], l.points[l.points.length - 1]]) if (Math.hypot(x - q[0], z - q[1]) < 20) return false;
    }
    if (net && net.at(x, z, HIT, 5)) return false;
    for (const u of used) if (Math.hypot(u.x - x, u.z - z) < 60) return false;
    const h = (a: number, b: number) => w.heightAt(a, b);
    const sx = Math.abs(h(x + 3.5, z) - h(x - 3.5, z)),
      sz = Math.abs(h(x, z + 3.5) - h(x, z - 3.5));
    if (Math.max(sx, sz) > 1.9) return false; // < ~15° across the hut
    return true;
  };
  /** soft cost: on / near a piste, far from the lift bottom, slope */
  const cost = (x: number, z: number, bx: number, bz: number, want: number): number => {
    let c = Math.abs(Math.hypot(x - bx, z - bz) - want) * 1.2;
    let pd = Infinity;
    for (const p of downhill) {
      if (p.area) {
        if (p.points.length >= 3 && inPoly(x, z, p.points)) c += 70;
        continue;
      }
      for (let i = 1; i < p.points.length; i++) pd = Math.min(pd, segD(x, z, p.points[i - 1], p.points[i]));
    }
    if (pd < 24) c += (24 - pd) * 6;
    if (w.pisteAt(x, z)) c += 25;
    const h = (a: number, b: number) => w.heightAt(a, b);
    c += (Math.abs(h(x + 3, z) - h(x - 3, z)) + Math.abs(h(x, z + 3) - h(x, z - 3))) * 6;
    return c;
  };
  const place = (bx: number, bz: number, name: string, xc: boolean, rings: number[], want: number, face?: Pt): void => {
    let best: { x: number; z: number; c: number } | null = null;
    for (const r of rings)
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * Math.PI * 2;
        const x = bx + Math.cos(a) * r,
          z = bz + Math.sin(a) * r;
        if (!hard(x, z)) continue;
        const c = cost(x, z, bx, bz, want);
        if (!best || c < best.c) best = { x, z, c };
      }
    if (!best) {
      console.info("[skis] no spot for", name);
      return;
    }
    const fx = face ? face[0] : bx,
      fz = face ? face[1] : bz;
    const yaw = Math.atan2(fx - best.x, fz - best.z);
    // sit on the lowest corner so nothing floats (the body reaches 1.3 m under the floor)
    let y = Infinity;
    for (const [cx, cz] of [
      [-3, -1.2],
      [3, -1.2],
      [-3, 1.2],
      [3, 1.2],
    ]) {
      const wx = best.x + Math.cos(yaw) * cx + Math.sin(yaw) * cz,
        wz = best.z - Math.sin(yaw) * cx + Math.cos(yaw) * cz;
      y = Math.min(y, w.heightAt(wx, wz));
    }
    const hut: Hut = { x: best.x, z: best.z, yaw, y, name, xc };
    used.push(hut);
    huts.push(hut);
  };

  // lift bases: clusters of chairlift / gondola bottom stations within 160 m
  type Base = { x: number; z: number; names: string[]; gondola: boolean };
  const bases: Base[] = [];
  for (const l of lifts) {
    if (l.type !== "gondola" && l.type !== "chair_lift") continue;
    const [x, z] = l.points[0];
    const b = bases.find((q) => Math.hypot(q.x - x, q.z - z) < 160);
    if (b) {
      b.names.push(l.name);
      if (l.type === "gondola") b.gondola = true;
    } else bases.push({ x, z, names: [l.name], gondola: l.type === "gondola" });
  }
  const front = f.spawns.find((s) => s.id === "frontslope");
  for (const b of bases) {
    const isFront = !!front && Math.hypot(front.x - b.x, front.z - b.z) < 160;
    const label = isFront
      ? "Front Slope"
      : b.names.some((n) => /south|sunny/i.test(n))
        ? "Levi South"
        : b.names.some((n) => /west/i.test(n))
          ? "Levi West"
          : (b.names.find((n) => /gondol/i.test(n)) ?? b.names[0]);
    place(b.x, b.z, `SkiBuddy hut · ${label}`, isFront, [24, 30, 36, 44, 52, 62, 75, 90], 34);
  }
  // the cross-country start: next to the course start / kota
  if (net) {
    const st = net.course?.start ?? net.kota ?? net.boards[0] ?? null;
    if (st) place(st.x, st.z, "SkiBuddy hut · XC start (latu)", true, [16, 22, 28, 36, 46, 58, 72], 24, [st.x, st.z]);
  }
  // solid: the player and the sim walk round it
  for (let i = 0; i < huts.length; i++) {
    const h = huts[i];
    P?.addBox(h.x, h.z, 3.15, 1.35, h.yaw, 2.6, 4); // (climb) the container hut: a flat roof to climb onto
    const rx = h.x + Math.cos(h.yaw) * 3.6,
      rz = h.z - Math.sin(h.yaw) * 3.6;
    P?.addBox(rx, rz, 0.35, 1.0, h.yaw);
    // the queue at the counter: decorations placed after this (src/season) leave it empty
    w.keepClear.counter(h.x, h.z, h.yaw, HUT_COUNTER_M, HUT_COUNTER_HALF);
    const fx = Math.sin(h.yaw),
      fz = Math.cos(h.yaw);
    interactionSpots.add(
      makeSpot({
        kind: "hut",
        ref: String(i),
        name: h.name,
        room: "",
        x: h.x + fx * HUT_COUNTER_M,
        z: h.z + fz * HUT_COUNTER_M,
        y: h.y,
        nx: fx,
        nz: fz,
        half: HUT_SERVE_HALF,
        depth: COUNTER_REACH_M,
        back: COUNTER_LEAN_M,
        aim: ANY_FACING,
      }),
    );
  }
  console.info(
    "[skis] huts",
    huts.map((h) => `${h.name} @ ${h.x.toFixed(0)},${h.z.toFixed(0)}`),
  );
  return huts;
}

export class SkiHire {
  readonly huts: Hut[] = [];
  private group = new THREE.Group();
  private windowMat = new THREE.MeshBasicMaterial({ color: 0x2a3138 });
  private courier: Courier | null = null;
  private model: VehicleModel | null = null;
  private ctx: Ctx | null = null;
  private riderLook: Look;
  private riderPose: Pose = newPose();
  private clerkLooks: Look[] = [];
  private clerkPose: Pose = newPose();
  private remotes = new Map<number, RemoteCourier>();
  private lastHutLine = 0;

  constructor(private o: SkiHireOptions) {
    this.group.name = "ski-huts";
    o.scene.add(this.group);
    this.riderLook = this.courierLook(1);
    this.huts.push(...placeHuts(o.world));
    // what is placed after the huts keeps the room they keep round themselves
    for (const h of this.huts) takeSpot(h.x, h.z, HUT_CLEAR_M);
    this.hutSpots = interactionSpots.of("hut");
    this.buildHuts();
    for (let i = 0; i < this.huts.length; i++) {
      const l = makeLook(new Rng(900 + i * 17), "ski");
      l.jacket.set(BRAND);
      this.clerkLooks.push(l);
    }
    // the poi list: huts + the Ski Rental shop(s)
    for (const h of this.huts) SKI_POIS.push({ x: h.x, z: h.z, name: h.name.replace(/^SkiBuddy hut · /, "Ski hire · ") });
    for (const v of o.world.features.venues) if (v.kind === "rental") SKI_POIS.push({ x: v.door[0], z: v.door[1], name: v.name });
    o.npcs.extras.push((c) => this.draw(c));
    this.registerActions();
    // multiplayer: courier poses ride on the quest relay; everything else goes on
    const prev = o.net.onQuest;
    o.net.onQuest = (id, nick, op, qid, data) => {
      if (qid === QID) this.receive(id, nick, op, data);
      else prev?.(id, nick, op, qid, data);
    };
  }

  private courierLook(seed: number): Look {
    const l = makeLook(new Rng(seed * 7919 + 13), "ski");
    l.jacket.set(BRAND);
    l.hatType = 1;
    return l;
  }

  private buildHuts(): void {
    if (!this.huts.length) return;
    const geo = hutGeometry();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const inst = new THREE.InstancedMesh(geo, mat, this.huts.length);
    inst.name = "ski-huts";
    // the hatch glow (warm at night) + the sign (both sides)
    const winGeo = new THREE.PlaneGeometry(3.0, 1.05).translate(0, 1.6, 1.245);
    const win = new THREE.InstancedMesh(winGeo, this.windowMat, this.huts.length);
    const signMat = new THREE.MeshBasicMaterial({ map: signTexture() });
    const signGeo = new THREE.PlaneGeometry(4.15, 0.78).translate(0, 3.35, 0.256);
    const sign = new THREE.InstancedMesh(signGeo, signMat, this.huts.length);
    const signBack = new THREE.InstancedMesh(
      signGeo
        .clone()
        .rotateY(Math.PI)
        .translate(0, 0, 0.4 - 0.0),
      signMat,
      this.huts.length,
    );
    this.huts.forEach((h, i) => {
      _m.compose(_v.set(h.x, h.y, h.z), _q.setFromEuler(_e.set(0, h.yaw, 0)), _s);
      inst.setMatrixAt(i, _m);
      win.setMatrixAt(i, _m);
      sign.setMatrixAt(i, _m);
      signBack.setMatrixAt(i, _m);
    });
    for (const m of [inst, win, sign, signBack]) {
      m.computeBoundingSphere();
      m.frustumCulled = false; // spread over the whole map: one draw call each
      this.group.add(m);
    }
  }

  // ================================================================ E at a hut

  /** The hut whose counter the player stands at (in front of the hatch), or null. */
  hutAt(s: SimState): Hut | null {
    const p = s.player;
    const sp = this.hutReach.pick(p.x, p.z, p.yaw, currentViewYaw());
    return sp ? (this.huts[Number(sp.ref)] ?? null) : null;
  }
  private hutSpots: InteractionSpot[] = [];
  private hutReach = new SpotReach(() => this.hutSpots);

  private registerActions(): void {
    registerAction({
      id: "skis:hut",
      priority: PRIORITY.door + 10,
      focus: "static",
      label: (s) => {
        const p = s.player;
        if (p.mode !== "walk" && p.mode !== "ski") return null;
        const h = this.hutAt(s);
        if (!h) return null;
        const st = s.stats;
        if (st.skiRental && !st.hasSkis) return `Fresh pair of your rental skis (€${REISSUE_FEE}) · SkiBuddy hut`;
        return st.hasSkis && st.hasLiftPass ? "SkiBuddy hut (rental · passes)" : `Rent skis${st.hasLiftPass ? "" : " / lift pass"} · SkiBuddy hut`;
      },
      run: (s) => {
        const h = this.hutAt(s);
        if (!h) return false;
        this.openHut(h);
      },
    });
  }

  openHut(h: Hut): void {
    const line = CLERK_LINES[this.lastHutLine++ % CLERK_LINES.length];
    this.o.openCounter(
      h.name.replace(/^SkiBuddy hut · /, "SkiBuddy · "),
      "Ski hire · lift passes",
      line,
      () => skiHireMenu(this.o.getState(), { xc: h.xc }),
      () => {
        const p = this.o.getState().player;
        return Math.hypot(p.x - h.x, p.z - h.z) < 6;
      },
    );
  }

  /** main.ts pickEntry: our "skihire:*" actions. True = handled. */
  onPick(e: MenuEntry): boolean {
    if (e.kind !== "action" || !e.id.startsWith("skihire:")) return false;
    if (e.id === "skihire:reissue") this.o.commands.push({ type: "skiHire", a: "reissue" });
    if (e.id === "skihire:stash") this.o.commands.push({ type: "skiHire", a: "shopStash" }); // (skistash)
    return true;
  }

  // ================================================================ courier: ordering

  /** nearest hut (or the Ski Rental) to (x, z) */
  private nearestHut(x: number, z: number): { name: string; d: number } {
    let best = { name: "Ski Rental", d: Infinity };
    for (const p of SKI_POIS) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < best.d) best = { name: p.name, d };
    }
    return best;
  }

  /** delivery fee: €9 + €6 / km from the nearest rental point + €5 at night */
  deliveryFee(s: SimState): number {
    const p = this.meetPoint(s);
    const km = this.nearestHut(p.x, p.z).d / 1000;
    const h = hourOfDay(s);
    return Math.max(9, Math.min(29, Math.round(9 + km * 6 + (h < 6 || h >= 22 ? 5 : 0))));
  }

  /** Where the courier can meet you: you (direct) or the nearest reachable spot, with a short description. */
  meetPoint(s: SimState): { x: number; z: number; direct: boolean; where: string } {
    const p = s.player;
    const w = this.o.world;
    const out = (x: number, z: number, yaw: number, d: number) => [x - Math.sin(yaw) * d, z - Math.cos(yaw) * d] as const;
    if (s.interior || p.mode === "inside") {
      const iw = s.interior ? this.o.interiors.interiorWorld(s.interior.id) : null;
      const v = w.features.venues.find((q) => q.id === (s.interior?.id.split(":")[0] ?? p.venueId));
      const door = iw?.door ?? (v ? { x: v.door[0], z: v.door[1], yaw: Math.atan2(-(v.door[0] - v.x), -(v.door[1] - v.z)) } : null);
      if (door) {
        const [x, z] = out(door.x, door.z, door.yaw, 6);
        return { x, z, direct: false, where: `outside ${iw?.name ?? v?.name ?? "the door"}` };
      }
    }
    if (p.mode === "lift" && p.liftId) {
      const l = w.features.lifts.find((q) => q.id === p.liftId);
      if (l) {
        const top = l.points[l.points.length - 1],
          prev = l.points[l.points.length - 2];
        const d = Math.hypot(top[0] - prev[0], top[1] - prev[1]) || 1;
        return { x: top[0] + ((top[0] - prev[0]) / d) * 25, z: top[1] + ((top[1] - prev[1]) / d) * 25, direct: false, where: `at the top of ${l.name}` };
      }
    }
    // deep off-road: far from every road, piste and XC track → the nearest of those
    const onPiste = !!w.pisteAt(p.x, p.z) || (XC_ENABLED && !!xcNet(w.features).at(p.x, p.z, HIT, 8));
    if (!onPiste) {
      const near = this.nearestTrack(p.x, p.z);
      if (near && near.d > 140) return { x: near.x, z: near.z, direct: false, where: `the nearest ${near.what}, ${Math.round(near.d)} m away` };
    }
    return { x: p.x, z: p.z, direct: true, where: "right where you stand" };
  }

  private nearestTrack(x: number, z: number): { x: number; z: number; d: number; what: string } | null {
    const f = this.o.world.features;
    let best: { x: number; z: number; d: number; what: string } | null = null;
    const seg = (a: Pt, b: Pt, what: string) => {
      const ux = b[0] - a[0],
        uz = b[1] - a[1];
      const L = ux * ux + uz * uz || 1;
      const t = Math.max(0, Math.min(1, ((x - a[0]) * ux + (z - a[1]) * uz) / L));
      const px = a[0] + ux * t,
        pz = a[1] + uz * t;
      const d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) best = { x: px, z: pz, d, what };
    };
    for (const r of f.roads) for (let i = 1; i < r.points.length; i++) seg(r.points[i - 1], r.points[i], "road");
    for (const p of f.pistes) {
      if (p.area || p.type !== "downhill") continue;
      for (let i = 1; i < p.points.length; i++) seg(p.points[i - 1], p.points[i], "piste");
    }
    return best;
  }

  /** null = can order, else why not */
  canOrder(s: SimState, kind: SkiKind, pass: boolean): string | null {
    if (this.courier) return "One courier at a time. They're all called Jari.";
    if (s.blackout) return "Not now.";
    const q = deliveryQuote(s, kind, pass, this.deliveryFee(s));
    if (q.nothing) return kind === "downhill" ? "You've already got skis and a pass." : "You've already got those.";
    if (s.stats.money < q.total) return `That's €${q.total}. You have €${Math.round(s.stats.money)}.`;
    return null;
  }

  order(kind: SkiKind, pass: boolean): boolean {
    const s = this.o.getState();
    const why = this.canOrder(s, kind, pass);
    if (why) {
      this.o.toast(why, "bad");
      return false;
    }
    const m = this.meetPoint(s);
    const hut = this.nearestHut(m.x, m.z);
    const fee = this.deliveryFee(s);
    const prep = Math.max(6, Math.min(14, 5 + hut.d / 250));
    this.courier = {
      phase: "prep",
      t: 0,
      total: 0,
      kind,
      pass,
      fee,
      prep,
      from: hut.name,
      x: 0,
      z: 0,
      yaw: 0,
      speed: 0,
      tx: m.x,
      tz: m.z,
      direct: m.direct,
      where: m.where,
      spawnT: 0,
      stuckT: 0,
      lastX: 0,
      lastZ: 0,
      detour: 0,
      detourT: 0,
      sendT: 0,
      retargetT: 0,
      paid: false,
      said: false,
      handT: 0,
      tryT: 0,
      riderOn: true,
      rx: 0,
      rz: 0,
      ryaw: 0,
      rphase: 0,
      rspeed: 0,
      shown: false,
    };
    this.riderLook = this.courierLook(1 + Math.floor(Math.random() * 1000));
    const q = deliveryQuote(s, kind, pass, fee);
    this.o.toast(
      `SkiBuddy: courier leaving ${hut.name.replace(/^Ski hire · /, "the ")} hut. ETA ~${Math.round(prep + 12)} s. €${q.total} on delivery.${m.direct ? "" : ` Meeting point: ${m.where}.`}`,
      "good",
    );
    return true;
  }

  cancel(): void {
    const c = this.courier;
    if (!c || c.phase === "hand" || c.phase === "leave") return;
    this.o.toast("SkiBuddy order cancelled. The courier sighs into his helmet.", "info");
    if (c.phase === "prep") this.courier = null;
    else this.toLeave(c);
  }

  get active(): boolean {
    return !!this.courier;
  }

  // ================================================================ courier: per frame

  update(dt: number): void {
    const s = this.o.getState();
    // night glow in the hut hatches
    const h = hourOfDay(s);
    const dark = Math.min(1, Math.max(0, Math.abs(h - 12) / 2.5 - 0.3));
    this.windowMat.color.setRGB(0.16 + 0.84 * dark, 0.19 + 0.64 * dark, 0.22 + 0.38 * dark);
    this.updateRemotes(dt, dark);
    const c = this.courier;
    skiCourier.on = !!c && c.phase !== "prep";
    if (!c) {
      this.o.events.skiTarget = null;
      return;
    }
    if (dt > 0) this.step(c, s, dt);
    if (!this.courier) {
      this.o.events.skiTarget = null;
      skiCourier.on = false;
      this.dropModel();
      return;
    }
    skiCourier.x = c.x;
    skiCourier.z = c.z;
    // waypoint when it can't come to you
    this.o.events.skiTarget = !c.direct && c.phase !== "leave" && c.phase !== "hand" ? { x: c.tx, z: c.tz, label: "SkiBuddy courier", icon: "🎿" } : null;
    // model
    if (c.phase !== "prep" && c.shown) {
      if (!this.model) {
        this.model = this.makeSled();
        this.group.add(this.model.root);
      }
      this.placeSled(this.model, c.x, c.z, c.yaw, c.speed, dark);
    } else this.dropModel();
  }

  private makeSled(): VehicleModel {
    const m = makeVehicleModel("snowmobile", BRAND);
    // the ski bag on the passenger seat
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 1.7), new THREE.MeshLambertMaterial({ color: 0x1b2f4a }));
    bag.position.set(0, 1.08, 0.85);
    m.body.add(bag);
    const tips = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.5), new THREE.MeshLambertMaterial({ color: 0xe0262b }));
    tips.position.set(0, 1.22, 1.75);
    m.body.add(tips);
    return m;
  }

  private placeSled(m: VehicleModel, x: number, z: number, yaw: number, speed: number, dark: number): void {
    const w = this.o.world;
    const y = w.heightAt(x, z);
    m.root.position.set(x, y, z);
    m.root.rotation.set(0, yaw, 0);
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    m.body.rotation.x = Math.atan2(w.heightAt(x + fx * 1.3, z + fz * 1.3) - w.heightAt(x - fx * 1.3, z - fz * 1.3), 2.6);
    setModelLights(m, true, dark);
    if (m.beam) {
      m.beam.visible = dark > 0.05 && Math.abs(speed) > 0.2;
      (m.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * dark;
    }
  }

  private dropModel(): void {
    if (!this.model) return;
    disposeModel(this.model);
    this.model = null;
  }

  private toLeave(c: Courier): void {
    c.phase = "leave";
    c.t = 0;
    c.riderOn = true;
    const p = this.o.getState().player;
    // drive off away from the player
    c.yaw = Math.atan2(-(c.x - p.x), -(c.z - p.z)) + Math.PI;
  }

  private hidden(x: number, z: number, minCam: number, far = 380): boolean {
    const s = this.o.getState();
    if (s.interior) return true; // the outdoor camera is off
    const ctx = this.ctx;
    if (!ctx) return true;
    return spawnHidden(ctx, x, this.o.world.heightAt(x, z), z, far, minCam, 3);
  }

  private unseenNow(x: number, z: number): boolean {
    const s = this.o.getState();
    if (s.interior) return true;
    const ctx = this.ctx;
    return !ctx || unseen(ctx, x, this.o.world.heightAt(x, z), z);
  }

  private trySpawn(c: Courier): boolean {
    const w = this.o.world;
    const tries = c.spawnT > 4 ? [180, 230, 290] : [85, 110, 140];
    let best: { x: number; z: number; sc: number } | null = null;
    const a0 = Math.random() * Math.PI * 2;
    for (const dist of tries)
      for (let k = 0; k < 20; k++) {
        const a = a0 + (k / 20) * Math.PI * 2;
        const x = c.tx + Math.cos(a) * dist,
          z = c.tz + Math.sin(a) * dist;
        const half = w.meta.size / 2 - 40;
        if (Math.abs(x) > half || Math.abs(z) > half) continue;
        POS.set(x, 0, z);
        if (w.collide(POS, 1.4)) continue;
        if (!this.hidden(x, z, 50)) continue;
        // how much of the straight run in is clear (trees, buildings)
        let clear = 0,
          n = 0;
        for (let d = 4; d < dist - 4; d += 4, n++) {
          POS.set(x + ((c.tx - x) * d) / dist, 0, z + ((c.tz - z) * d) / dist);
          if (!w.collide(POS, 1.1)) clear++;
        }
        const sc = (clear / Math.max(1, n)) * 100 + (w.isOnRoad(x, z) || w.pisteAt(x, z) ? 20 : 0) - dist * 0.05;
        if (!best || sc > best.sc) best = { x, z, sc };
      }
    if (!best) return false;
    c.x = best.x;
    c.z = best.z;
    c.yaw = Math.atan2(-(c.tx - best.x), -(c.tz - best.z));
    c.lastX = c.x;
    c.lastZ = c.z;
    c.shown = true;
    return true;
  }

  /** Drive towards (tx, tz) with simple obstacle avoidance; returns the distance left. */
  private drive(c: Courier, tx: number, tz: number, dt: number, stopAt: number): number {
    const w = this.o.world;
    const dx = tx - c.x,
      dz = tz - c.z;
    const dist = Math.hypot(dx, dz);
    const want = dist <= stopAt ? 0 : Math.min(13, (dist - stopAt) * 0.9 + 1.5);
    c.speed += Math.max(-8 * dt, Math.min(4 * dt, want - c.speed));
    let ty = Math.atan2(-dx, -dz);
    if (c.detourT > 0) {
      c.detourT -= dt;
      ty += c.detour;
    } else {
      // look ahead: blocked? try the first clear heading either side
      const look = (yaw: number) => {
        POS.set(c.x - Math.sin(yaw) * 4, 0, c.z - Math.cos(yaw) * 4);
        return !w.collide(POS, 1.1);
      };
      if (dist > 6 && !look(ty)) {
        for (const off of [0.5, -0.5, 1.0, -1.0, 1.5, -1.5, 2.2, -2.2]) {
          if (look(ty + off)) {
            c.detour = off;
            c.detourT = 1.2;
            ty += off;
            break;
          }
        }
      }
    }
    let da = ty - c.yaw;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    c.yaw += da * Math.min(1, 3.2 * dt);
    POS.set(c.x - Math.sin(c.yaw) * c.speed * dt, 0, c.z - Math.cos(c.yaw) * c.speed * dt);
    w.collide(POS, 1.0);
    c.x = POS.x;
    c.z = POS.z;
    // stuck: a hard detour
    c.stuckT += dt;
    if (c.stuckT > 1.5) {
      if (Math.hypot(c.x - c.lastX, c.z - c.lastZ) < 1.2 && want > 0.5) {
        c.detour = Math.random() < 0.5 ? 1.6 : -1.6;
        c.detourT = 1.5;
      }
      c.stuckT = 0;
      c.lastX = c.x;
      c.lastZ = c.z;
    }
    return dist;
  }

  private step(c: Courier, s: SimState, dt: number): void {
    const p = s.player;
    c.t += dt;
    c.total += dt;
    // follow the player (or re-pick the meeting point when they go in / come out)
    c.retargetT -= dt;
    if (c.phase !== "hand" && c.phase !== "leave" && c.retargetT <= 0) {
      c.retargetT = 0.5;
      const m = this.meetPoint(s);
      c.tx = m.x;
      c.tz = m.z;
      if (c.direct !== m.direct && c.phase !== "prep")
        this.o.toast(m.direct ? "SkiBuddy: the courier is coming straight to you." : `SkiBuddy: the courier will wait ${m.where}.`, "info");
      c.direct = m.direct;
      c.where = m.where;
    }
    const pd = Math.hypot(p.x - c.x, p.z - c.z);
    const canTake = !s.interior && (p.mode === "walk" || p.mode === "ski" || p.mode === "crashed" || (p.mode === "drive" && Math.abs(p.speed) < 1));
    switch (c.phase) {
      case "prep":
        if (c.t >= c.prep) {
          c.spawnT += dt;
          c.tryT -= dt;
          if (c.tryT > 0) break;
          c.tryT = 0.25;
          if (this.trySpawn(c)) {
            c.phase = "drive";
            c.t = 0;
          } else if (c.spawnT > 10) {
            // the player keeps looking everywhere: come in from far behind them anyway, still unseen
            c.spawnT = 5;
          }
        }
        break;
      case "drive": {
        const d = this.drive(c, c.tx, c.tz, dt, c.direct ? 4.5 : 3);
        // way off course (blocked by forest, river…): hop closer while nobody's looking
        if (c.t > 18 && d > 30 && this.unseenNow(c.x, c.z)) {
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2,
              r = 28 + (k % 3) * 6;
            const x = c.tx + Math.cos(a) * r,
              z = c.tz + Math.sin(a) * r;
            POS.set(x, 0, z);
            if (this.o.world.collide(POS, 1.4) || !this.hidden(x, z, 18)) continue;
            c.x = x;
            c.z = z;
            c.yaw = Math.atan2(-(c.tx - x), -(c.tz - z));
            c.t = 10;
            break;
          }
        }
        if (d < (c.direct ? 6 : 4.5) && c.speed < 1.5) {
          c.phase = "wait";
          c.t = 0;
          c.speed = 0;
          if (!c.direct) this.o.toast(`SkiBuddy: your courier is waiting ${c.where}.`, "good");
        }
        break;
      }
      case "wait":
        c.speed = 0;
        if (pd < 8.5 && canTake) {
          c.phase = "hand";
          c.t = 0;
          c.riderOn = false;
          const rx = Math.cos(c.yaw),
            rz = -Math.sin(c.yaw);
          c.rx = c.x + rx * 0.9;
          c.rz = c.z + rz * 0.9;
          c.rphase = 0;
        } else if (Math.hypot(c.tx - c.x, c.tz - c.z) > 12) {
          c.phase = "drive"; // the player moved on
          c.t = 0;
        } else if (c.t > 120) {
          this.o.toast("SkiBuddy: the courier gave up waiting and left. No charge, but you've been rated 1 star.", "bad");
          this.toLeave(c);
        }
        break;
      case "hand": {
        // walk over with the skis on the shoulder, hand them over (~1 s), walk back to the sled
        let gx: number, gz: number;
        if (!c.paid) {
          const ang = Math.atan2(c.rx - p.x, c.rz - p.z);
          gx = p.x + Math.sin(ang) * 1.1;
          gz = p.z + Math.cos(ang) * 1.1;
        } else {
          gx = c.x + Math.cos(c.yaw) * 0.9;
          gz = c.z - Math.sin(c.yaw) * 0.9;
        }
        const dx = gx - c.rx,
          dz = gz - c.rz,
          d = Math.hypot(dx, dz);
        c.rspeed = d > 0.15 ? Math.min(1.7, d * 2) : 0;
        if (d > 0.05) {
          c.rx += (dx / d) * Math.min(d, c.rspeed * dt);
          c.rz += (dz / d) * Math.min(d, c.rspeed * dt);
          if (c.rspeed > 0.3) c.ryaw = Math.atan2(-dx, -dz);
        }
        c.rphase += c.rspeed * dt * ((Math.PI * 2) / 1.4);
        if (!c.paid && (d < 0.3 || c.t > 5)) {
          c.ryaw = Math.atan2(-(p.x - c.rx), -(p.z - c.rz));
          if (!c.said) {
            c.said = true;
            c.handT = 0;
            this.o.npcs.say(COURIER_LINES[Math.floor(Math.random() * COURIER_LINES.length)], c.rx, this.o.world.heightAt(c.rx, c.rz) + 2.1, c.rz);
          }
          c.handT += dt;
          if (c.handT > 1.1) {
            c.paid = true;
            c.t = 0;
            this.o.commands.push({ type: "skiHire", a: "deliver", kind: c.kind, pass: c.pass, fee: c.fee });
          }
        }
        if (c.paid && ((c.t > 1.0 && d < 0.3) || c.t > 6)) this.toLeave(c);
        else if (!c.paid && !canTake && pd > 12) {
          c.phase = "wait"; // walked off / went inside: back on the sled, wait
          c.t = 0;
          c.riderOn = true;
          c.said = false;
        }
        break;
      }
      case "leave": {
        const ax = c.x - Math.sin(c.yaw) * 200,
          az = c.z - Math.cos(c.yaw) * 200;
        if (c.t < 1.5) c.speed = 0;
        else this.drive(c, ax, az, dt, 0);
        const gone = c.t > 4 && pd > 45 && this.unseenNow(c.x, c.z);
        if (gone || c.t > 90) {
          this.courier = null;
          this.o.net.sendQuest("done", QID, []);
          return;
        }
        break;
      }
    }
    // multiplayer: 1 Hz pose (2 Hz during the handover)
    if (c.phase !== "prep") {
      c.sendT -= dt;
      if (c.sendT <= 0) {
        c.sendT = c.phase === "hand" ? 0.5 : 1;
        this.o.net.sendQuest("prog", QID, [
          Math.round(c.x * 100),
          Math.round(c.z * 100),
          Math.round(c.yaw * 1000),
          PHASES.indexOf(c.phase),
          Math.round(c.rx * 100),
          Math.round(c.rz * 100),
          c.riderOn ? 1 : 0,
          Math.round(c.speed * 10),
        ]);
      }
    }
  }

  // ================================================================ drawing (inside the NPC batch)

  private draw(c: Ctx): void {
    this.ctx = c;
    const time = c.time;
    // hut clerks: standing at the counter's end
    for (let i = 0; i < this.huts.length; i++) {
      const h = this.huts[i];
      const lx = -1.95,
        lz = 1.75;
      const x = h.x + Math.cos(h.yaw) * lx + Math.sin(h.yaw) * lz,
        z = h.z - Math.sin(h.yaw) * lx + Math.cos(h.yaw) * lz;
      if ((x - c.px) ** 2 + (z - c.pz) ** 2 > 90 * 90) continue;
      const y = this.o.world.heightAt(x, z);
      const lod = lodFor(c, x, y, z, 120);
      if (lod < 0) continue;
      idlePose(this.clerkPose, time, i % 3, i * 1.7);
      if (i % 2 === 0) this.clerkPose.phone = Math.sin(time * 0.2 + i) > 0.2;
      c.batch.add(x, y, z, h.yaw + Math.PI + 0.5, this.clerkPose, this.clerkLooks[i], lod);
    }
    // our courier
    const k = this.courier;
    if (k && k.phase !== "prep" && k.shown)
      this.drawRider(c, k.x, k.z, k.yaw, k.speed, k.riderOn, k.rx, k.rz, k.ryaw, k.rphase, k.rspeed, this.riderLook, !k.paid);
    // other players' couriers
    for (const r of this.remotes.values()) {
      if (!r.shown) continue;
      const ry = Math.atan2(-(r.trx - r.rx), -(r.trz - r.rz));
      const moving = Math.hypot(r.trx - r.rx, r.trz - r.rz) > 0.2;
      this.drawRider(c, r.x, r.z, r.yaw, r.speed, r.riderOn, r.rx, r.rz, moving ? ry : r.yaw, r.rphase, moving ? 1.5 : 0, r.look, r.phase === 3);
    }
  }

  private drawRider(
    c: Ctx,
    x: number,
    z: number,
    yaw: number,
    speed: number,
    on: boolean,
    rx: number,
    rz: number,
    ryaw: number,
    rphase: number,
    rspeed: number,
    look: Look,
    carrying: boolean,
  ): void {
    const w = this.o.world;
    if (on) {
      const y = w.heightAt(x, z);
      const lod = lodFor(c, x, y, z);
      if (lod < 0) return;
      sledRidePose(this.riderPose, { role: 0, scale: look.scale, bulk: look.bulk, speed, steer: 0, time: c.time, seed: 3 });
      const ay = SLED_ANCHOR[0][0],
        az = SLED_ANCHOR[0][1];
      // sled frame: forward = -z; local (0, ay, az) rotated by yaw
      const px = x + Math.sin(yaw) * az,
        pz = z + Math.cos(yaw) * az;
      c.batch.add(px, y + ay, pz, yaw, this.riderPose, look, lod);
      return;
    }
    const y = w.heightAt(rx, rz);
    const lod = lodFor(c, rx, y, rz);
    if (lod < 0) return;
    if (rspeed > 0.1) walkPose(this.riderPose, rphase, rspeed);
    else idlePose(this.riderPose, c.time, 1, 2);
    if (carrying) skisOnShoulder(this.riderPose);
    c.batch.add(rx, y, rz, ryaw, this.riderPose, look, lod);
  }

  // ================================================================ multiplayer

  private receive(id: number, nick: string, op: string, data: unknown[]): void {
    if (id === this.o.net.selfId) return;
    if (op === "done") {
      const r = this.remotes.get(id);
      if (r) r.done = true;
      return;
    }
    if (op !== "prog" || data.length < 8) return;
    const n = data.map((v) => Number(v));
    if (n.some((v) => !Number.isFinite(v))) return;
    const [x, z, yaw, phase, rx, rz, on, sp] = [n[0] / 100, n[1] / 100, n[2] / 1000, n[3], n[4] / 100, n[5] / 100, n[6] === 1, n[7] / 10];
    let r = this.remotes.get(id);
    if (!r) {
      r = {
        x,
        z,
        yaw,
        tx: x,
        tz: z,
        tyaw: yaw,
        rx,
        rz,
        trx: rx,
        trz: rz,
        riderOn: on,
        phase,
        speed: sp,
        last: now(),
        done: false,
        shown: false,
        said: false,
        rphase: 0,
        model: null,
        look: this.courierLook(id),
        nick,
      };
      this.remotes.set(id, r);
    }
    r.tx = x;
    r.tz = z;
    r.tyaw = yaw;
    r.trx = rx;
    r.trz = rz;
    r.speed = sp;
    if (!on && r.riderOn) {
      r.rx = rx;
      r.rz = rz;
    }
    r.riderOn = on;
    if (phase === 3 && r.phase !== 3) r.said = false;
    r.phase = phase;
    r.last = now();
    r.done = false;
  }

  private updateRemotes(dt: number, dark: number): void {
    const t = now();
    for (const [id, r] of this.remotes) {
      // glide towards the last reported pose (1-2 Hz updates)
      const k = Math.min(1, dt * 2.5);
      const jump = Math.hypot(r.tx - r.x, r.tz - r.z) > 40;
      r.x = jump ? r.tx : r.x + (r.tx - r.x) * k;
      r.z = jump ? r.tz : r.z + (r.tz - r.z) * k;
      let da = r.tyaw - r.yaw;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      r.yaw += da * k;
      const rd = Math.hypot(r.trx - r.rx, r.trz - r.rz);
      if (rd > 0.05) {
        const st = Math.min(rd, 1.8 * dt);
        r.rx += ((r.trx - r.rx) / rd) * st;
        r.rz += ((r.trz - r.rz) / rd) * st;
        r.rphase += st * ((Math.PI * 2) / 1.4);
      }
      // (popin) only appear once it has been out of sight
      if (!r.shown && this.unseenNow(r.x, r.z)) r.shown = true;
      if (r.shown && r.phase === 3 && !r.said && !r.riderOn) {
        r.said = true;
        this.o.npcs.say(`"SkiBuddy delivery for ${r.nick}!"`, r.rx, this.o.world.heightAt(r.rx, r.rz) + 2.1, r.rz);
      }
      const stale = t - r.last > 6000;
      if ((r.done || stale) && (this.unseenNow(r.x, r.z) || t - r.last > 30000)) {
        if (r.model) disposeModel(r.model);
        this.remotes.delete(id);
        continue;
      }
      if (r.shown) {
        if (!r.model) {
          r.model = this.makeSled();
          this.group.add(r.model.root);
        }
        this.placeSled(r.model, r.x, r.z, r.yaw, r.speed, dark);
      }
    }
  }

  // ================================================================ phone app

  phoneApp(): { name: string; sub: string; color: string; title: string; foot: string; render: (body: HTMLElement, full: boolean) => void } {
    let key = "";
    return {
      name: "SkiBuddy",
      sub: "skis delivered · huts",
      color: BRAND,
      title: "SkiBuddy",
      foot: "Rental skis are yours for the trip. Lost them? €8 for a fresh pair.",
      render: (body, full) => {
        const s = this.o.getState();
        const c = this.courier;
        const k = c
          ? `on:${c.phase === "prep" ? "p" : "d"}`
          : `off:${s.stats.hasSkis}:${s.stats.hasLiftPass}:${s.stats.skiRental ?? ""}:${Math.round(s.stats.money)}`;
        const status = body.querySelector<HTMLElement>(".sb-status");
        if (!full && k === key && status) {
          const html = this.statusHtml(s);
          if (status.innerHTML !== html) status.innerHTML = html;
          return;
        }
        key = k;
        this.renderApp(body, s);
      },
    };
  }

  private statusHtml(s: SimState): string {
    const c = this.courier;
    const p = s.player;
    if (!c) {
      const m = this.meetPoint(s);
      const st = s.stats;
      const has = st.hasSkis
        ? `You have <b>${st.xcSkis ? SKI_LABEL[st.xcSkis] : "downhill skis"}</b>${st.hasLiftPass ? " and a <b>lift pass</b>" : ", no lift pass"}.`
        : st.skiRental
          ? `Your rental <b>${SKI_LABEL[st.skiRental]}</b> went missing. A fresh pair is €${REISSUE_FEE}.`
          : "No skis yet.";
      const hut = this.nearestHut(p.x, p.z);
      return `${has}<br>📍 Delivery to: <b>${m.where}</b>.<br>Nearest hut: ${hut.name.replace(/^Ski hire · /, "")} (${hut.d < 1000 ? `${Math.round(hut.d)} m` : `${(hut.d / 1000).toFixed(1)} km`}).`;
    }
    const d = Math.round(Math.hypot(c.x - p.x, c.z - p.z));
    switch (c.phase) {
      case "prep":
        return `🎿 Packing your bag at ${c.from.replace(/^Ski hire · /, "the ")} hut… leaves in <b>${Math.max(1, Math.ceil(c.prep - c.t))} s</b>.`;
      case "drive":
        return `🛷 Courier on the way · <b>${d} m</b>${c.direct ? "" : `<br>Meeting point: ${c.where} (follow the arrow)`}`;
      case "wait":
        return c.direct ? `🛷 <b>Your courier is here.</b> Walk over.` : `🛷 Waiting ${c.where} · ${d} m from you`;
      case "hand":
        return `🤝 Handover. Sign with your mitten.`;
      case "leave":
        return `👋 Delivered. Rate your courier: ★★★★★ (mandatory)`;
    }
  }

  private renderApp(body: HTMLElement, s: SimState): void {
    const c = this.courier;
    const st = s.stats;
    const fee = this.deliveryFee(s);
    let html = `<div class="ph-card hi sb-status">${this.statusHtml(s)}</div>`;
    if (c) {
      if (c.phase === "prep" || c.phase === "drive" || c.phase === "wait")
        html += `<button class="ph-row" data-a="cancel"><span>✕</span><span class="n">Cancel the delivery</span><span class="m">free</span></button>`;
    } else {
      const opts: { kind: SkiKind; pass: boolean; label: string }[] = [
        { kind: "downhill", pass: true, label: st.hasLiftPass ? "Downhill skis" : "Downhill skis + lift pass" },
      ];
      if (!st.hasLiftPass && st.hasSkis && !st.xcSkis) opts[0].label = "Lift pass";
      if (!st.hasLiftPass) opts.push({ kind: "downhill", pass: false, label: "Downhill skis only" });
      if (XC_ENABLED) opts.push({ kind: "classic", pass: false, label: "XC skis, classic" }, { kind: "skate", pass: false, label: "XC skis, skate" });
      html += `<div class="ph-sec">Deliver to me · €${fee} delivery</div>`;
      opts.forEach((o, i) => {
        const q = deliveryQuote(s, o.kind, o.pass, fee);
        if (!o.pass && o.kind === "downhill" && q.skis === 0) return;
        const why = this.canOrder(s, o.kind, o.pass);
        const parts = [q.skis ? `skis €${q.skis}` : "", q.pass ? `pass €${q.pass}` : ""].filter(Boolean).join(" + ");
        html += `<button class="ph-row" data-i="${i}" ${why ? `disabled title="${why.replace(/"/g, "&quot;")}"` : ""}><span>🎿</span><span class="n">${o.label}<br><small style="opacity:.75">${parts || "nothing to bring"} + delivery</small></span><span class="m">€${q.total}</span></button>`;
      });
      html += `<div class="ph-card">Or walk to a <b>SkiBuddy hut</b> (blue ski sign on the map) at any lift base, the XC start or a hotel reception (ski storage).</div>`;
      body.dataset.opts = JSON.stringify(opts);
    }
    body.innerHTML = html;
    body.querySelectorAll<HTMLButtonElement>("button[data-i]").forEach((b) => {
      b.onclick = () => {
        const opts = JSON.parse(body.dataset.opts ?? "[]") as { kind: SkiKind; pass: boolean }[];
        const o = opts[Number(b.dataset.i)];
        if (o && this.order(o.kind, o.pass)) this.renderApp(body, this.o.getState());
      };
    });
    const cb = body.querySelector<HTMLButtonElement>("button[data-a=cancel]");
    if (cb)
      cb.onclick = () => {
        this.cancel();
        this.renderApp(body, this.o.getState());
      };
  }
}
