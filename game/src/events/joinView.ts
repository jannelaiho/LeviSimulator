/**
 * (join) What the (join) feature looks like, locally and for other players, through one vcol code (src/bus/wire.ts):
 *
 *   bus / coach   seated on the coach floor (bench pose lifted by the floor height)
 *   torch         right arm up, a lit torch in the fist (flame sprites + a glow; a real light only for your own
 *                 torch on the high tier)
 *   sparkler      right arm waving a sparkler (white sparks)
 *   lie           on your back in the snow, looking up
 *
 * Hooks, all chained (whoever was there before still runs): avatar.emote (local pose), net.joinBits (the wire code),
 * remoteSled.pose (other players' pose, the hook remotes.ts calls with vcol for walkers / skiers outdoors).
 */
import * as THREE from "three";
import type { Pose, Look } from "../npc/rig";
import { HIP_H } from "../npc/rig";
import { crashPose } from "../npc/anim";
import { benchPose } from "../player/sit";
import { remoteSled } from "../net/remotes";
import { quality } from "../render/quality";
import { joinFromWire, joinToWire, JK } from "../bus/wire";

export interface JoinLocal {
  kind: number;
  /** seat lift (m) for bus / coach */
  lift: number;
}

interface Hand {
  x: number;
  y: number;
  z: number;
  kind: number;
  seen: boolean;
}

export interface JoinViewOpts {
  scene: THREE.Scene;
  avatar: { emote: ((t: Pose, mode: string, time: number) => number | null) | null; root: THREE.Object3D };
  net: { joinBits?: () => number } | null;
  /** what the local player is doing now (null = nothing) */
  local: () => JoinLocal | null;
}

const SEAT_H = 0.45;
const UARM = 0.29,
  FARM = 0.27,
  SHOULDER_X = 0.2;
const _e = new THREE.Euler(),
  _t = new THREE.Matrix4(),
  _s = new THREE.Vector3();
const R0 = new THREE.Matrix4(),
  R = new THREE.Matrix4(),
  Pm = new THREE.Matrix4(),
  Tm = new THREE.Matrix4(),
  Sm = new THREE.Matrix4(),
  Em = new THREE.Matrix4();
const V = new THREE.Vector3();
function loc(
  out: THREE.Matrix4,
  parent: THREE.Matrix4,
  tx: number,
  ty: number,
  tz: number,
  rx: number,
  ry: number,
  rz: number,
  order: THREE.EulerOrder,
): THREE.Matrix4 {
  _e.set(rx, ry, rz, order);
  _t.makeRotationFromEuler(_e);
  _t.elements[12] = tx;
  _t.elements[13] = ty;
  _t.elements[14] = tz;
  return out.multiplyMatrices(parent, _t);
}
/** the right fist in world space (same chain as src/player/weaponView.ts handFrame) */
function fist(x: number, y: number, z: number, yaw: number, p: Pose, look: Partial<Look> | null, out: THREE.Vector3): THREE.Vector3 {
  const sc = look?.scale ?? 1,
    bulk = look?.bulk ?? 1,
    stoop = look?.stoop ?? 0;
  _e.set(0, yaw, 0, "YXZ");
  R0.makeRotationFromEuler(_e);
  R0.scale(_s.set(sc, sc, sc));
  R0.elements[12] = x;
  R0.elements[13] = y + p.rootY;
  R0.elements[14] = z;
  loc(R, R0, 0, 0, 0, p.rootPitch, 0, p.rootRoll, "XYZ");
  loc(Pm, R, 0, HIP_H - p.crouch, 0, 0, p.pelvisYaw, 0, "XYZ");
  loc(Tm, Pm, 0, 0.05, 0, -(p.torsoPitch + stoop), p.torsoYaw, p.torsoRoll, "XZY");
  loc(Sm, Tm, SHOULDER_X * bulk, 0.48, 0, p.shR, p.twistR ?? 0, p.armOutR, "ZXY");
  loc(Em, Sm, 0, -UARM, 0, p.elbowR, 0, 0, "XYZ");
  return out.set(0, -FARM - 0.05, 0).applyMatrix4(Em);
}

/** pose for a (join) kind on top of whatever the base pose is; returns the smoothing rate */
export function joinPose(t: Pose, kind: number, lift: number, time: number, seed: number): number | null {
  switch (kind) {
    case JK.bus:
    case JK.coach:
      benchPose(t, time, seed, SEAT_H);
      t.rootY = lift;
      t.skis = 0;
      t.poles = false;
      return 10;
    case JK.torch:
      t.shR = 2.75;
      t.elbowR = 0.2;
      t.armOutR = 0.15;
      t.cup = false;
      return null;
    case JK.sparkler:
      t.shR = 2.0 + Math.sin(time * 9 + seed) * 0.55;
      t.elbowR = 0.5 + Math.sin(time * 9 + seed + 1) * 0.3;
      t.armOutR = 0.3 + Math.sin(time * 4.5 + seed) * 0.35;
      t.cup = false;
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
  private light: THREE.PointLight | null = null;
  private time = 0;
  readonly stats = { remoteJoin: 0, drawn: 0 };

  constructor(private o: JoinViewOpts) {
    this.group.name = "join-hands";
    o.scene.add(this.group);
    // the wire code
    if (o.net) {
      o.net.joinBits = () => {
        const l = o.local();
        return l ? joinToWire(l.kind, l.lift * 100) : 0;
      };
    }
    // local pose
    const prevEm = o.avatar.emote;
    o.avatar.emote = (t, mode, time) => {
      const l = o.local();
      if (l && (mode === "walk" || mode === "ski")) {
        const r = joinPose(t, l.kind, l.lift, time, 0.4);
        if (l.kind === JK.bus || l.kind === JK.coach || l.kind === JK.lie) return r; // whole-body poses win
        const prev = prevEm?.(t, mode, time) ?? null;
        joinPose(t, l.kind, l.lift, time, 0.4); // arm on top of a wheel emote
        return r ?? prev;
      }
      return prevEm?.(t, mode, time) ?? null;
    };
    // other players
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
        const h = this.hands.get(id) ?? { x: 0, y: 0, z: 0, kind: 0, seen: true };
        fist(s.x, y, s.z, s.yaw, tp, null, V);
        h.x = V.x;
        h.y = V.y;
        h.z = V.z;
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

  /** Every frame, after the avatar and the remote players have been posed. */
  frame(dt: number, local: { x: number; y: number; z: number; yaw: number; pose: Pose | null; look: Look | null } | null): void {
    this.time += dt;
    let n = 0,
      ns = 0;
    const draw = (x: number, y: number, z: number, kind: number, seed: number) => {
      const st = this.stick(ns++);
      st.visible = true;
      st.position.set(x, y - 0.2, z);
      const fl = 0.85 + 0.15 * Math.sin(this.time * 17 + seed) + 0.08 * Math.sin(this.time * 31 + seed * 2);
      if (kind === JK.torch) {
        const a = this.sprite(n++);
        a.visible = true;
        a.position.set(x, y + 0.42, z);
        a.scale.setScalar(0.55 * fl);
        (a.material as THREE.SpriteMaterial).color.setRGB(1, 0.55, 0.15);
        const b = this.sprite(n++);
        b.visible = true;
        b.position.set(x, y + 0.5, z);
        b.scale.setScalar(0.25 * fl);
        (b.material as THREE.SpriteMaterial).color.setRGB(1, 0.92, 0.6);
        const g = this.sprite(n++);
        g.visible = true;
        g.position.set(x, y + 0.42, z);
        g.scale.setScalar(2.2 * fl);
        (g.material as THREE.SpriteMaterial).color.setRGB(0.25, 0.1, 0.02);
      } else {
        for (let k = 0; k < 3; k++) {
          const a = this.sprite(n++);
          a.visible = true;
          const ang = this.time * 23 + k * 2.1 + seed;
          a.position.set(x + Math.cos(ang) * 0.12, y + 0.3 + Math.sin(ang * 1.3) * 0.08, z + Math.sin(ang) * 0.12);
          a.scale.setScalar((0.18 + 0.12 * Math.abs(Math.sin(ang * 3))) * (k === 0 ? 2 : 1));
          (a.material as THREE.SpriteMaterial).color.setRGB(1, 0.95, 0.8);
        }
      }
    };
    const l = this.o.local();
    let lx = 0,
      ly = 0,
      lz = 0,
      lit = false;
    if (local && l && (l.kind === JK.torch || l.kind === JK.sparkler) && local.pose && this.o.avatar.root.visible) {
      fist(local.x, local.y, local.z, local.yaw, local.pose, local.look, V);
      draw(V.x, V.y, V.z, l.kind, 0);
      lx = V.x;
      ly = V.y;
      lz = V.z;
      lit = l.kind === JK.torch;
    }
    for (const [id, h] of this.hands) {
      if (!h.seen) {
        this.hands.delete(id);
        continue;
      }
      h.seen = false; // re-set by the remote hook each frame it is drawn
      draw(h.x, h.y, h.z, h.kind, id);
    }
    for (let i = n; i < this.flames.length; i++) this.flames[i].visible = false;
    for (let i = ns; i < this.sticks.length; i++) this.sticks[i].visible = false;
    this.stats.drawn = ns;
    // your own torch lights the snow around you (high tier only: one light)
    if (lit && quality.tier === "high") {
      if (!this.light) {
        this.light = new THREE.PointLight(0xff9a40, 0, 14, 2);
        this.group.add(this.light);
      }
      this.light.visible = true;
      this.light.position.set(lx, ly + 0.5, lz);
      this.light.intensity = 6 * (0.85 + 0.15 * Math.sin(this.time * 17));
    } else if (this.light) this.light.visible = false;
  }
}

const STICK_GEO = new THREE.CylinderGeometry(0.025, 0.03, 0.75, 6);
const STICK_MAT = new THREE.MeshLambertMaterial({ color: 0x4a3220 });

let tex: THREE.Texture | null = null;
/** soft round glow for the flame / spark sprites */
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
