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

export interface JoinLocal {
  kind: number;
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
  local: () => JoinLocal | null;
  pinLight: (light: LightSource | null) => void;
}

const SEAT_H = 0.45;
const BODY = newBodyFrame(),
  ARM = newArmFrame();
const V = new THREE.Vector3();
function fist(x: number, y: number, z: number, yaw: number, p: Pose, look: Partial<Look> | null, out: THREE.Vector3): THREE.Vector3 {
  const m = placeFigure(BODY, x, y, z, yaw, p, look);
  placeArm(ARM, BODY.torso, m.pose, false, look?.bulk ?? 1, m);
  return out.set(0, -FARM - 0.05, 0).applyMatrix4(ARM.fore);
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
      t.armOutR = 0.15;
      t.cup = false;
      boardUnderLeftArm(t);
      return null;
    case JK.sparkler:
      t.shR = 2.0 + Math.sin(time * 9 + seed) * 0.55;
      t.elbowR = 0.5 + Math.sin(time * 9 + seed + 1) * 0.3;
      t.armOutR = 0.3 + Math.sin(time * 4.5 + seed) * 0.35;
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
  private pinned = false;
  private torchLight: LightSource = { x: 0, y: 0, z: 0, color: new THREE.Color(0xff9a40), intensity: 0, distance: 14 };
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
      h.seen = false;
      draw(h.x, h.y, h.z, h.kind, id);
    }
    for (let i = n; i < this.flames.length; i++) this.flames[i].visible = false;
    for (let i = ns; i < this.sticks.length; i++) this.sticks[i].visible = false;
    this.stats.drawn = ns;
    if (lit && quality.tier === "high") {
      this.torchLight.x = lx;
      this.torchLight.y = ly + 0.5;
      this.torchLight.z = lz;
      this.torchLight.intensity = 6 * (0.85 + 0.15 * Math.sin(this.time * 17));
      this.o.pinLight(this.torchLight);
      this.pinned = true;
    } else if (this.pinned) {
      this.o.pinLight(null);
      this.pinned = false;
    }
  }
}

const STICK_GEO = new THREE.CylinderGeometry(0.025, 0.03, 0.75, 6);
const STICK_MAT = artMaterial("things", new THREE.MeshLambertMaterial({ color: 0x4a3220 }));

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
