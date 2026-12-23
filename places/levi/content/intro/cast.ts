// The intro's actors, built from the game's own models: the jointed crowd rig (src/npc/rig.ts) posed with
import * as THREE from "three";
import type { World } from "../../../../game/src/types";
import { CharacterBatch, newPose, type Look, type Pose } from "../../../../game/src/npc/rig";
import { makeLook, playerLook, type Outfit } from "../../../../game/src/npc/look";
import { Rng } from "../../../../game/src/npc/rng";
import { makeVehicleModel, disposeModel, setModelLights, type VehicleModel } from "../../../../game/src/drive/models";
import { BeastBatch } from "../../../../game/src/npc/beast/batch";
import { reindeerCoat } from "../../../../game/src/npc/beast/coats";
import { deerPose, type DeerMood } from "../../../../game/src/npc/beast/deer";
import { newBeastPose } from "../../../../game/src/npc/beast/pose";
import type { VehicleKind } from "../../../../game/src/sim/driveTypes";

export const yawOf = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

export class Cast {
  readonly batch: CharacterBatch;
  readonly hero: Look = playerLook();
  private looks = new Map<string, Look>();
  readonly pose: Pose = newPose();
  readonly tmp: Pose = newPose();
  constructor(capacity: number) {
    this.batch = new CharacterBatch(capacity, "intro-cast");
    this.batch.glow.value = 0.12;
  }
  look(key: string, outfit: Outfit, seed: number): Look {
    let l = this.looks.get(key);
    if (!l) {
      l = makeLook(new Rng(seed), outfit);
      this.looks.set(key, l);
    }
    return l;
  }
  tourLook(key: "guide" | "t1" | "t2" | "herder" | "aila"): Look {
    const T: Record<string, [number, Outfit, string | null, 0 | 1 | 2]> = {
      guide: [4102, "ski", "#d9a400", 1],
      t1: [4103, "ski", null, 1],
      t2: [4104, "ski", null, 1],
      herder: [4105, "local", "#27425e", 2],
      aila: [4106, "local", "#2f5b3a", 0],
    };
    let l = this.looks.get("tour-" + key);
    if (!l) {
      const [seed, outfit, jacket, hat] = T[key];
      l = makeLook(new Rng(seed), outfit, null);
      if (jacket) l.jacket.set(jacket);
      l.hatType = hat;
      this.looks.set("tour-" + key, l);
    }
    return l;
  }
  begin(night: number): void {
    this.batch.glow.value = 0.1 + 0.25 * night;
    this.batch.begin();
  }
  add(x: number, y: number, z: number, yaw: number, pose: Pose, look: Look): void {
    this.batch.add(x, y, z, yaw, pose, look, 0);
  }
  end(): void {
    this.batch.end();
  }
}

export class Car {
  readonly m: VehicleModel;
  dist = 0;
  constructor(kind: VehicleKind | "bus", color: string, parent: THREE.Object3D) {
    this.m = makeVehicleModel(kind as VehicleKind, color);
    this.m.root.visible = false;
    if (this.m.beam) this.m.beam.visible = false;
    this.m.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !(mesh.material as THREE.Material).transparent) mesh.castShadow = mesh.receiveShadow = true;
    });
    parent.add(this.m.root);
  }
  place(world: World, x: number, z: number, yaw: number, dist: number, steer = 0): void {
    const r = this.m.root;
    r.visible = true;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw),
      rx = Math.cos(yaw),
      rz = -Math.sin(yaw);
    const L = 2.2,
      W = 0.8;
    const yf = world.heightAt(x + fx * L, z + fz * L),
      yb = world.heightAt(x - fx * L, z - fz * L);
    const yr = world.heightAt(x + rx * W, z + rz * W),
      yl = world.heightAt(x - rx * W, z - rz * W);
    r.position.set(x, (yf + yb + yr + yl) / 4, z);
    r.rotation.set(0, yaw, 0, "YXZ");
    this.m.body.rotation.set(Math.atan2(yf - yb, 2 * L), 0, Math.atan2(yr - yl, 2 * W) * 0.6, "XYZ");
    const wr = this.m.wheelR || 0.33;
    for (const w of this.m.wheels) {
      const spin = w.getObjectByName("spin");
      if (spin) spin.rotation.x = -dist / wr;
    }
    for (const w of this.m.frontWheels) w.rotation.y = steer;
  }
  lights(on: boolean, dark: number): void {
    this.m.tail.color.setHex(0x7a0d0d);
    setModelLights(this.m, on, dark);
    if (this.m.beam) {
      this.m.beam.visible = on && dark > 0.05;
      (this.m.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * dark;
    }
  }
  blue(t: number): void {
    const on = Math.sin(t * 14) > 0;
    if (this.m.blue[0]) this.m.blue[0].color.setHex(on ? 0x2a4cff : 0x0a0f30).multiplyScalar(on ? 6 : 1);
    if (this.m.blue[1]) this.m.blue[1].color.setHex(on ? 0x0a0f30 : 0x2a4cff).multiplyScalar(on ? 1 : 6);
  }
  hide(): void {
    this.m.root.visible = false;
  }
  dispose(): void {
    disposeModel(this.m);
  }
}

export class BlueWash {
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private static N = 24;
  constructor(
    parent: THREE.Object3D,
    readonly R = 16,
  ) {
    const N = BlueWash.N;
    const g = new THREE.PlaneGeometry(2 * R, 2 * R, N, N).rotateX(-Math.PI / 2);
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
    this.pos = g.attributes.position as THREE.BufferAttribute;
    this.col = g.attributes.color as THREE.BufferAttribute;
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.col.setUsage(THREE.DynamicDrawUsage);
    const m = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }
  place(height: (x: number, z: number) => number, x: number, z: number, yaw: number, t: number, gain = 1): void {
    const N = BlueWash.N,
      R = this.R,
      step = (2 * R) / N;
    const spin = t * 7.5 + yaw;
    const y0 = height(x, z);
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        const k = j * (N + 1) + i;
        const lx = -R + i * step,
          lz = -R + j * step;
        const px = x + lx,
          pz = z + lz;
        this.pos.setXYZ(k, lx, height(px, pz) + 0.05 - y0, lz);
        const d = Math.hypot(lx, lz);
        const a = Math.atan2(lx, lz);
        const lobe = Math.max(0, Math.cos(a - spin)) ** 6 + Math.max(0, Math.cos(a - spin - Math.PI)) ** 6;
        const fall = Math.max(0, 1 - d / R) ** 1.6 / (1 + d * 0.15);
        const v = gain * fall * (0.25 + 0.75 * lobe) * (d < 1.6 ? d / 1.6 : 1);
        this.col.setXYZ(k, 0.08 * v, 0.2 * v, 0.95 * v);
      }
    this.pos.needsUpdate = this.col.needsUpdate = true;
    this.mesh.position.set(x, y0, z);
    this.mesh.visible = true;
  }
  hide(): void {
    this.mesh.visible = false;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

const DEER_AT = new THREE.Matrix4();
const DEER_TURN = new THREE.Euler(0, 0, 0, "YXZ");
const DEER_SIZE = new THREE.Vector3();
const DEER_POSE = newBeastPose();
const DEER_MOOD: DeerMood = { phase: 0, v: 0, time: 0, seed: 0, graze: 0, slope: 0 };
const BIG_ANTLERS = 0b0011;

export class Deer {
  private readonly batch = new BeastBatch("reindeer", 1, "intro-deer");
  readonly root = this.batch.group;
  constructor(
    parent: THREE.Object3D,
    private readonly size: number,
    private readonly tint: number,
  ) {
    this.root.visible = false;
    parent.add(this.root);
  }
  /** `graze` lowers the head, 1 to the ground, and `look` turns it. */
  place(world: World, x: number, z: number, yaw: number, phase: number, v: number, graze: number, look: number, t: number): void {
    this.root.visible = true;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const slope = Math.max(-0.4, Math.min(0.4, Math.atan2(world.heightAt(x + fx, z + fz) - world.heightAt(x - fx, z - fz), 2)));
    DEER_AT.makeRotationFromEuler(DEER_TURN.set(slope, yaw, 0, "YXZ"))
      .scale(DEER_SIZE.setScalar(this.size))
      .setPosition(x, world.heightAt(x, z), z);
    DEER_MOOD.phase = phase / (Math.PI * 2);
    DEER_MOOD.v = v / this.size;
    DEER_MOOD.time = t;
    DEER_MOOD.seed = this.tint;
    DEER_MOOD.slope = slope;
    deerPose(DEER_POSE, DEER_MOOD);
    DEER_POSE.neck += (-1.78 - DEER_POSE.neck) * graze;
    DEER_POSE.head += (0.72 - DEER_POSE.head) * graze;
    DEER_POSE.neckYaw = look * 0.65;
    DEER_POSE.headYaw = look * 0.35;
    this.batch.begin();
    this.batch.add(DEER_AT, DEER_POSE, reindeerCoat(this.tint), BIG_ANTLERS);
    this.batch.end();
  }
  glow(k: number): void {
    this.batch.glow.value = k;
  }
  hide(): void {
    this.root.visible = false;
  }
  dispose(): void {
    this.root.removeFromParent();
    this.batch.dispose();
  }
}

export class Gear {
  readonly group = new THREE.Group();
  readonly skis: THREE.Mesh[] = [];
  readonly poles: THREE.Mesh[] = [];
  constructor(parent: THREE.Object3D, color: THREE.Color) {
    const skiGeo = new THREE.BoxGeometry(0.09, 0.03, 1.65).translate(0, 0.015, 0);
    const poleGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.2, 5).rotateX(Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({ color });
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x2a2d33 });
    for (let i = 0; i < 2; i++) {
      const s = new THREE.Mesh(skiGeo, mat);
      const p = new THREE.Mesh(poleGeo, poleMat);
      s.castShadow = p.castShadow = true;
      s.rotation.order = p.rotation.order = "YXZ";
      this.skis.push(s);
      this.poles.push(p);
      this.group.add(s, p);
    }
    this.group.visible = false;
    parent.add(this.group);
  }
}

export const rand = (i: number, j = 0): number => {
  const s = Math.sin(i * 127.1 + j * 311.7 + 74.7) * 43758.5453;
  return s - Math.floor(s);
};
