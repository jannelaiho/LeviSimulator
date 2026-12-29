import * as THREE from "three";
import type { Pose, Look } from "../npc/rig";
import { FARM, newArmFrame, newBodyFrame, placeArm, placeFigure } from "../npc/skeleton";
import { crashPose, seatedPose } from "../npc/anim";
import { boardUnderLeftArm } from "../npc/equipment";
import { benchPose } from "../player/sit";
import { remoteSled } from "../net/remotes";
import { quality } from "../render/quality";
import type { LightSource } from "../world/lights";
import { joinFromWire, joinToWire, JK } from "../bus/wire";
import { artMaterial } from "../art/hooks";
import { hash01 } from "../npc/rng";
import { SPARKLER_BURN_S } from "../season/sparklers";
import { Fizz, MAX_SPARKLERS, Nearest, OWN_SPARKLER, type PlayFizz } from "../season/sparklerCrowd";

export interface JoinLocal {
  kind: number;
  lift: number;
  /** Share of a sparkler still unburnt, from 1 to 0. */
  left?: number;
}

interface Hand {
  kind: number;
  age: number;
  seen: boolean;
}

interface DrawnFriend {
  visible: boolean;
  held: { x: number; y: number; z: number; yaw: number };
  drawnPose: Pose;
  renderedLook: Look;
}

interface OwnBody {
  root: THREE.Object3D;
  renderedYaw: number;
  pose: Pose;
  renderedLook: Look;
}

export interface JoinViewOpts {
  scene: THREE.Scene;
  avatar: { emote: ((t: Pose, mode: string, time: number) => number | null) | null } & OwnBody;
  net: { joinBits?: () => number; remotes: { map: Map<number, DrawnFriend> } } | null;
  local: () => JoinLocal | null;
  pinLight: (light: LightSource | null) => void;
  fizz: PlayFizz;
}

const SEAT_H = 0.45;
const BODY = newBodyFrame(),
  ARM = newArmFrame();
const V = new THREE.Vector3();
const DIR = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
/** The right fist, and in `dir` the way the forearm points beyond it. */
function fist(x: number, y: number, z: number, yaw: number, p: Pose, look: Partial<Look> | null, out: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 {
  const m = placeFigure(BODY, x, y, z, yaw, p, look);
  placeArm(ARM, BODY.torso, m.pose, false, look?.bulk ?? 1, m);
  dir.set(0, -1, 0).transformDirection(ARM.fore);
  return out.set(0, -FARM - 0.05, 0).applyMatrix4(ARM.fore);
}

/** As `fist`, of the body the player's own screen draws: sunk into the snow, turned on a board, upside down in a flip. */
function ownFist(body: OwnBody, out: THREE.Vector3, dir: THREE.Vector3): void {
  const { root } = body;
  fist(0, 0, 0, body.renderedYaw, body.pose, body.renderedLook, out, dir);
  out.applyQuaternion(root.quaternion).add(root.position);
  dir.applyQuaternion(root.quaternion);
}

const WIRE_M = 0.42;
const WIRE_GRIP_M = 0.1;
const STREAKS = 20;
const FORKED_EVERY = 3;
const SEGMENTS = STREAKS + 2 * Math.ceil(STREAKS / FORKED_EVERY);
const FLICKS_A_SECOND = 30;
const RAYS = 128;

const rays = new Float32Array(RAYS * 4);
for (let i = 0; i < RAYS; i++) {
  const u = hash01(i, 1, 0x5a) * 2 - 1,
    a = hash01(i, 2, 0x5a) * Math.PI * 2,
    r = Math.sqrt(1 - u * u);
  rays.set([r * Math.cos(a), u, r * Math.sin(a), hash01(i, 3, 0x5a)], i * 4);
}

function line(out: Float32Array, o: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
  out[o] = ax;
  out[o + 1] = ay;
  out[o + 2] = az;
  out[o + 3] = bx;
  out[o + 4] = by;
  out[o + 5] = bz;
  return o + 6;
}

/** Where along the wire, in metres from the fist, a sparkler burns when `left` of it is unburnt. */
export const burnPoint = (left: number): number => WIRE_GRIP_M + (WIRE_M - WIRE_GRIP_M) * Math.min(1, Math.max(0, left));

/** `flick` picks which of the fixed rays fly this moment. */
export function writeStreaks(out: Float32Array, at: number, x: number, y: number, z: number, flick: number, seed: number): number {
  let o = at;
  for (let i = 0; i < STREAKS; i++) {
    const k = ((flick * 13 + seed * 7 + i * 5) & (RAYS - 1)) * 4;
    const dx = rays[k],
      dy = rays[k + 1],
      dz = rays[k + 2],
      far = rays[k + 3];
    const from = 0.015 + far * 0.06,
      to = from + 0.05 + far * 0.13;
    const ex = x + dx * to,
      ey = y + dy * to - to * to * 1.2,
      ez = z + dz * to;
    o = line(out, o, x + dx * from, y + dy * from, z + dz * from, ex, ey, ez);
    if (i % FORKED_EVERY) continue;
    for (let f = 1; f <= 2; f++) {
      const j = ((k / 4 + f * 31) & (RAYS - 1)) * 4;
      o = line(out, o, ex, ey, ez, ex + (dx + rays[j] * 0.8) * 0.035, ey + (dy + rays[j + 1] * 0.8) * 0.035, ez + (dz + rays[j + 2] * 0.8) * 0.035);
    }
  }
  return o;
}

export function joinPose(t: Pose, kind: number, lift: number, time: number, seed: number): number | null {
  switch (kind) {
    case JK.bus:
    case JK.coach:
      benchPose(t, time, seed, SEAT_H);
      t.rootY = lift;
      t.skis = 0;
      t.poles = false;
      return 10;
    case JK.derby:
      seatedPose(t, time, seed, false);
      t.rootY = -0.27;
      t.shL = t.shR = 0.95 + Math.sin(time * 3 + seed) * 0.06;
      t.elbowL = t.elbowR = 0.35;
      t.skis = 0;
      t.poles = false;
      t.cup = false;
      return 10;
    case JK.torch:
      t.shR = 2.75;
      t.elbowR = 0.2;
      t.armOutR = 0.41;
      t.cup = false;
      boardUnderLeftArm(t);
      return null;
    case JK.sparkler:
      t.shR = 2.1 + Math.sin(time * 5.5 + seed) * 0.4;
      t.elbowR = 0.4 + Math.sin(time * 5.5 + seed + 1) * 0.2;
      t.armOutR = 0.55 + Math.sin(time * 2.75 + seed) * 0.3;
      t.cup = false;
      boardUnderLeftArm(t);
      return 18;
    case JK.lie:
      crashPose(t, 0, time, 0);
      t.armOutL = t.armOutR = 0.6;
      t.headYaw = 0;
      t.expr = 1;
      return 6;
  }
  return null;
}

export class JoinView {
  private hands = new Map<number, Hand>();
  private group = new THREE.Group();
  private flames: THREE.Sprite[] = [];
  private sticks: THREE.Mesh[] = [];
  private wires: THREE.Mesh[] = [];
  private readonly streakAt = new Float32Array(MAX_SPARKLERS * SEGMENTS * 6);
  private readonly streaks: THREE.LineSegments;
  private pinned = false;
  private torchLight: LightSource = { x: 0, y: 0, z: 0, color: new THREE.Color(0xff9a40), intensity: 0, distance: 14 };
  private sparkLight: LightSource = { x: 0, y: 0, z: 0, color: new THREE.Color(0xffd9a0), intensity: 0, distance: 7 };
  private nFlames = 0;
  private nSticks = 0;
  private nWires = 0;
  private time = 0;
  private readonly nearest = new Nearest(MAX_SPARKLERS);
  private readonly fizz: Fizz;
  readonly stats = { remoteJoin: 0, drawn: 0 };

  constructor(private o: JoinViewOpts) {
    this.fizz = new Fizz(o.fizz);
    this.group.name = "join-hands";
    o.scene.add(this.group);
    const lines = new THREE.BufferGeometry();
    lines.setAttribute("position", new THREE.BufferAttribute(this.streakAt, 3).setUsage(THREE.DynamicDrawUsage));
    lines.setDrawRange(0, 0);
    this.streaks = new THREE.LineSegments(
      lines,
      artMaterial(
        "sparks",
        new THREE.LineBasicMaterial({ color: 0xffd08a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }),
      ),
    );
    this.streaks.frustumCulled = false;
    this.streaks.visible = false;
    this.group.add(this.streaks);
    // the wire code
    if (o.net) {
      o.net.joinBits = () => {
        const l = o.local();
        return l ? joinToWire(l.kind, l.lift * 100) : 0;
      };
    }
    const prevEm = o.avatar.emote;
    o.avatar.emote = (t, mode, time) => {
      const l = o.local();
      if (l && (mode === "walk" || mode === "ski")) {
        const r = joinPose(t, l.kind, l.lift, time, 0.4);
        if (l.kind === JK.bus || l.kind === JK.coach || l.kind === JK.lie || l.kind === JK.derby) return r;
        const prev = prevEm?.(t, mode, time) ?? null;
        joinPose(t, l.kind, l.lift, time, 0.4);
        return r ?? prev;
      }
      return prevEm?.(t, mode, time) ?? null;
    };
    const prevR = remoteSled.pose;
    remoteSled.pose = (id, s, mode, down, tp, y, time, dt) => {
      const jw = !down ? joinFromWire(s.vcol) : null;
      if (!jw) {
        this.hands.delete(id);
        return prevR?.(id, s, mode, down, tp, y, time, dt) ?? null;
      }
      this.stats.remoteJoin++;
      const r = joinPose(tp, jw.kind, jw.lift, time, id * 0.37);
      if (jw.kind === JK.torch || jw.kind === JK.sparkler) {
        const h = this.hands.get(id) ?? { kind: 0, age: 0, seen: true };
        if (h.kind !== jw.kind) h.age = 0;
        h.kind = jw.kind;
        h.seen = true;
        this.hands.set(id, h);
      } else this.hands.delete(id);
      return r ?? 12;
    };
  }

  private sprite(i: number): THREE.Sprite {
    let s = this.flames[i];
    if (!s) {
      s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTex(),
          color: 0xffa040,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          transparent: true,
          opacity: 0.9,
          fog: false,
        }),
      );
      artMaterial("sparks", s.material);
      this.flames.push(s);
      this.group.add(s);
    }
    return s;
  }
  private stick(i: number): THREE.Mesh {
    let m = this.sticks[i];
    if (!m) {
      m = new THREE.Mesh(STICK_GEO, STICK_MAT);
      this.sticks.push(m);
      this.group.add(m);
    }
    return m;
  }

  private wire(i: number): THREE.Mesh {
    let m = this.wires[i];
    if (!m) {
      m = new THREE.Mesh(WIRE_GEO, WIRE_MAT);
      this.wires.push(m);
      this.group.add(m);
    }
    return m;
  }

  private flame(x: number, y: number, z: number, size: number, r: number, g: number, b: number): void {
    const a = this.sprite(this.nFlames++);
    a.visible = true;
    a.position.set(x, y, z);
    a.scale.setScalar(size);
    (a.material as THREE.SpriteMaterial).color.setRGB(r, g, b);
  }

  private drawTorch(x: number, y: number, z: number, seed: number): void {
    const st = this.stick(this.nSticks++);
    st.visible = true;
    st.position.set(x, y - 0.2, z);
    const fl = 0.85 + 0.15 * Math.sin(this.time * 17 + seed) + 0.08 * Math.sin(this.time * 31 + seed * 2);
    this.flame(x, y + 0.42, z, 0.55 * fl, 1, 0.55, 0.15);
    this.flame(x, y + 0.5, z, 0.25 * fl, 1, 0.92, 0.6);
    this.flame(x, y + 0.42, z, 2.2 * fl, 0.25, 0.1, 0.02);
  }

  /** Leaves the burning point in `V`. */
  private drawSparkler(x: number, y: number, z: number, dx: number, dy: number, dz: number, left: number, seed: number): void {
    const w = this.wire(this.nWires);
    w.visible = true;
    w.position.set(x, y, z);
    w.quaternion.setFromUnitVectors(UP, DIR.set(dx, dy, dz));
    const at = burnPoint(left);
    V.set(x + dx * at, y + dy * at, z + dz * at);
    const flick = Math.floor(this.time * FLICKS_A_SECOND);
    writeStreaks(this.streakAt, this.nWires * SEGMENTS * 6, V.x, V.y, V.z, flick, seed);
    this.nWires++;
    this.fizz.burning(V.x, V.y, V.z, seed === OWN_SPARKLER);
    const fl = 0.8 + 0.2 * rays[((flick * 5 + seed) & (RAYS - 1)) * 4 + 3];
    this.flame(V.x, V.y, V.z, 0.09 * fl, 1, 0.96, 0.82);
    this.flame(V.x, V.y, V.z, 0.6 * fl, 0.3, 0.2, 0.08);
  }

  frame(dt: number): void {
    this.time += dt;
    this.nFlames = this.nSticks = this.nWires = 0;
    this.nearest.clear();
    this.fizz.clear();
    const l = this.o.local();
    const { avatar } = this.o;
    const own = avatar.root.position;
    let lit: LightSource | null = null;
    if (l && (l.kind === JK.torch || l.kind === JK.sparkler) && avatar.root.visible) {
      ownFist(avatar, V, DIR);
      if (l.kind === JK.torch) {
        this.drawTorch(V.x, V.y, V.z, 0);
        lit = this.torchLight;
        lit.x = V.x;
        lit.y = V.y + 0.5;
        lit.z = V.z;
        lit.intensity = 6 * (0.85 + 0.15 * Math.sin(this.time * 17));
      } else {
        this.drawSparkler(V.x, V.y, V.z, DIR.x, DIR.y, DIR.z, l.left ?? 1, OWN_SPARKLER);
        lit = this.sparkLight;
        lit.x = V.x;
        lit.y = V.y;
        lit.z = V.z;
        lit.intensity = 1.6 + 0.9 * rays[(Math.floor(this.time * FLICKS_A_SECOND) & (RAYS - 1)) * 4 + 3];
      }
    }
    for (const [id, h] of this.hands) {
      if (!h.seen) {
        this.hands.delete(id);
        continue;
      }
      h.seen = false;
      h.age += dt;
      const r = this.o.net?.remotes.map.get(id);
      if (!r?.visible) continue;
      if (h.kind === JK.sparkler) {
        this.nearest.offer(id, Math.hypot(r.held.x - own.x, r.held.y - own.y, r.held.z - own.z));
        continue;
      }
      fist(r.held.x, r.held.y, r.held.z, r.held.yaw, r.drawnPose, r.renderedLook, V, DIR);
      this.drawTorch(V.x, V.y, V.z, id);
    }
    const friends = Math.min(this.nearest.count, MAX_SPARKLERS - this.nWires);
    for (let i = 0; i < friends; i++) {
      const id = this.nearest.ids[i];
      const r = this.o.net!.remotes.map.get(id)!;
      fist(r.held.x, r.held.y, r.held.z, r.held.yaw, r.drawnPose, r.renderedLook, V, DIR);
      this.drawSparkler(V.x, V.y, V.z, DIR.x, DIR.y, DIR.z, 1 - this.hands.get(id)!.age / SPARKLER_BURN_S, id);
    }
    this.fizz.tick(dt);
    for (let i = this.nFlames; i < this.flames.length; i++) this.flames[i].visible = false;
    for (let i = this.nSticks; i < this.sticks.length; i++) this.sticks[i].visible = false;
    for (let i = this.nWires; i < this.wires.length; i++) this.wires[i].visible = false;
    this.streaks.visible = this.nWires > 0;
    if (this.nWires > 0) {
      this.streaks.geometry.setDrawRange(0, this.nWires * SEGMENTS * 2);
      this.streaks.geometry.getAttribute("position").needsUpdate = true;
    }
    this.stats.drawn = this.nSticks + this.nWires;
    if (lit && quality.tier === "high") {
      this.o.pinLight(lit);
      this.pinned = true;
    } else if (this.pinned) {
      this.o.pinLight(null);
      this.pinned = false;
    }
  }
}

const STICK_GEO = new THREE.CylinderGeometry(0.025, 0.03, 0.75, 6);
const STICK_MAT = artMaterial("things", new THREE.MeshLambertMaterial({ color: 0x4a3220 }));
const WIRE_GEO = new THREE.CylinderGeometry(0.007, 0.007, WIRE_M, 5).translate(0, WIRE_M / 2, 0);
const WIRE_MAT = artMaterial("things", new THREE.MeshLambertMaterial({ color: 0x5c5c5c }));

let tex: THREE.Texture | null = null;
function glowTex(): THREE.Texture {
  if (tex) return tex;
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.35, "rgba(255,255,255,0.6)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  tex = new THREE.CanvasTexture(c);
  return tex;
}
