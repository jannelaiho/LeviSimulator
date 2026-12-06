// (intro2) The intro's actors, built from the game's own models: the jointed crowd rig (src/npc/rig.ts) posed with
// the shared animation library, the drivable vehicle models (src/drive/models.ts), the reindeer meshes
// (src/npc/reindeer.ts). Everything is placed as a pure function of shot time, so a shot looks the same every run.
import * as THREE from "three";
import type { World } from "../types";
import { CharacterBatch, newPose, type Look, type Pose } from "../npc/rig";
import { makeLook, playerLook, type Outfit } from "../npc/look";
import { Rng } from "../npc/rng";
import { makeVehicleModel, disposeModel, setModelLights, type VehicleModel } from "../drive/models";
import { reindeerGeometries } from "../npc/reindeer";
import type { VehicleKind } from "../sim/driveTypes";

export const yawOf = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

/** Everyone in the intro: one instanced crowd batch (the NPCs' own rig and shader). */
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
  /** A seeded extra (same look every run). */
  look(key: string, outfit: Outfit, seed: number): Look {
    let l = this.looks.get(key);
    if (!l) {
      l = makeLook(new Rng(seed), outfit);
      this.looks.set(key, l);
    }
    return l;
  }
  /** (intro2) the tours' people, seeded as src/tours/view.ts seeds them (same faces, same jackets) */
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
      l = makeLook(new Rng(seed), outfit);
      if (jacket) l.jacket.set(jacket);
      l.hatType = hat;
      this.looks.set("tour-" + key, l);
    }
    return l;
  }
  begin(night: number): void {
    this.batch.glow.value = 0.1 + 0.25 * night; // like the player avatar: readable in the dark
    this.batch.begin();
  }
  add(x: number, y: number, z: number, yaw: number, pose: Pose, look: Look): void {
    this.batch.add(x, y, z, yaw, pose, look, 0);
  }
  end(): void {
    this.batch.end();
  }
}

/** A drivable-vehicle model (the same one the player drives), placed on the terrain. */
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
  /** Put it at (x, z) facing yaw, pitched / rolled to the ground; `dist` drives the wheel spin. */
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
    // setModelLights multiplies the current lens colours: start from the model's base colours every frame
    this.m.tail.color.setHex(0x7a0d0d);
    setModelLights(this.m, on, dark);
    if (this.m.beam) {
      this.m.beam.visible = on && dark > 0.05;
      (this.m.beam.material as THREE.MeshBasicMaterial).opacity = 0.5 * dark;
    }
  }
  /** Police light bar (same blink as src/drive/index.ts). */
  blue(t: number): void {
    const on = Math.sin(t * 14) > 0;
    // (brighter than in play: the bar is a few pixels at this distance, so let it bloom)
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

/**
 * (intro2) The police light bar's blue on the snow: the game has no dynamic lights, so a terrain-hugging grid
 * (draped over the ground and the ploughed banks) is tinted additively by two beacon lobes turning round the car.
 */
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
  /** centre (x, z) = the light bar, h = its height above the ground; yaw = the car's; t = shot time */
  place(height: (x: number, z: number) => number, x: number, z: number, yaw: number, t: number, gain = 1): void {
    const N = BlueWash.N,
      R = this.R,
      step = (2 * R) / N;
    const spin = t * 7.5 + yaw; // two lobes, half a turn apart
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
        const v = gain * fall * (0.25 + 0.75 * lobe) * (d < 1.6 ? d / 1.6 : 1); // not under the car itself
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

/** A reindeer from the herd's own meshes (src/npc/reindeer.ts), posed like the herd does. */
export class Deer {
  readonly root = new THREE.Group();
  private head: THREE.Mesh;
  private legs: THREE.Mesh[] = [];
  private static geo: ReturnType<typeof reindeerGeometries> | null = null;
  private static mat: THREE.MeshLambertMaterial | null = null;
  /** (intro2) night glow like the crowd shader's (the fur reads as a black cut-out under street lights otherwise) */
  static readonly glow = { value: 0 };
  static material(): THREE.MeshLambertMaterial {
    if (!Deer.mat) {
      const m = new THREE.MeshLambertMaterial({ vertexColors: true });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uDeerGlow = Deer.glow;
        sh.fragmentShader = sh.fragmentShader
          .replace("void main() {", "uniform float uDeerGlow;\nvoid main() {")
          .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * uDeerGlow;");
      };
      m.customProgramCacheKey = () => "intro-deer-glow";
      Deer.mat = m;
    }
    return Deer.mat;
  }
  constructor(parent: THREE.Object3D, tint = 1) {
    const g = (Deer.geo ??= reindeerGeometries());
    const mat = Deer.material();
    const body = new THREE.Mesh(g.body, mat);
    this.head = new THREE.Mesh(g.head, mat);
    this.head.position.set(0, 1.12, -0.55);
    this.head.rotation.order = "YXZ";
    this.root.add(body, this.head);
    for (let k = 0; k < 4; k++) {
      const leg = new THREE.Mesh(g.leg, mat);
      const front = k < 2,
        side = k % 2 ? 1 : -1;
      leg.position.set(side * 0.17, 0.82, front ? -0.45 : 0.5);
      this.legs.push(leg);
      this.root.add(leg);
    }
    this.root.scale.setScalar(tint);
    this.root.traverse((o) => ((o as THREE.Mesh).isMesh ? ((o as THREE.Mesh).castShadow = true) : 0));
    this.root.visible = false;
    parent.add(this.root);
  }
  /** phase = gait phase (radians), v = speed 0..1, graze 0..1 (head down), look = head yaw */
  place(world: World, x: number, z: number, yaw: number, phase: number, v: number, graze: number, look: number, t: number): void {
    const r = this.root;
    r.visible = true;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const pitch = Math.atan2(world.heightAt(x + fx, z + fz) - world.heightAt(x - fx, z - fz), 2);
    r.position.set(x, world.heightAt(x, z) + Math.abs(Math.sin(phase)) * 0.02 * v, z);
    r.rotation.set(Math.max(-0.4, Math.min(0.4, pitch)), yaw, 0, "YXZ");
    const chew = Math.sin(t * 6) * 0.03 * graze;
    this.head.rotation.set(-1.15 * graze + chew, look, 0, "YXZ");
    for (let k = 0; k < 4; k++) {
      const front = k < 2,
        side = k % 2 ? 1 : -1;
      const ph = phase + (front ? 0 : Math.PI) + (side > 0 ? Math.PI : 0);
      this.legs[k].rotation.set(Math.sin(ph) * 0.45 * Math.min(1, v), 0, 0);
    }
  }
  hide(): void {
    this.root.visible = false;
  }
}

/** Yard-sale gear (like src/player/yardSale.ts: plain ski / pole shapes in the gear colour). */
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

/** Seeded 0..1 */
export const rand = (i: number, j = 0): number => {
  const s = Math.sin(i * 127.1 + j * 311.7 + 74.7) * 43758.5453;
  return s - Math.floor(s);
};
