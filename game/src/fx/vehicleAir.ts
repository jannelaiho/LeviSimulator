import * as THREE from "three";
import type { ShapeKind } from "../drive/vehicleLook";
import type { VehicleKind } from "../sim/driveTypes";
import { LOW_END } from "../ui/device";
import { wx } from "../weather/state";
import { breathMaterial, frost } from "./breath";
import type { SkiSpray } from "./skiSpray";

const N = LOW_END ? 60 : 200;
const SEEN_M = LOW_END ? 30 : 55;
const MAX_PX = 160;
const RISE = 0.3;

/** Where the exhaust comes out, from the middle of the vehicle on the ground: metres right, up and back. */
const PIPES: Partial<Record<ShapeKind, readonly [number, number, number]>> = {
  car: [-0.55, 0.32, 2.3],
  taxi: [-0.55, 0.32, 2.35],
  pickup: [-0.55, 0.4, 2.6],
  van: [-0.55, 0.36, 2.5],
  police: [-0.55, 0.36, 2.5],
  bus: [-0.8, 0.45, 6.2],
  plow: [-0.8, 0.5, 3.6],
  snowcat: [1, 3.3, -1.4],
  snowmobile: [0.32, 0.3, -0.7],
};
const EXHAUST_PER_S = 11;
const EXHAUST_LIFE_S = 2.4;
/** m/s from which the wind of driving tears the exhaust apart at once. */
const TORN_MS = 6;

const SPARSE = LOW_END ? 0.25 : 1;
/** Half the width of the snow cloud behind a big vehicle, and how far back it starts. */
const CLOUDS: Partial<Record<ShapeKind, readonly [number, number]>> = { bus: [1.2, 6.2], plow: [1.3, 3.8] };
const CLOUD_FROM_MS = 5;
const CLOUD_PER_S = 260 * SPARSE;
/** Where the plough's snow leaves its blades, from the middle of the vehicle on the ground: metres right and back. */
const BLADE_END = [1.72, -4.2] as const;
const WING_END = [2.0, 1.2] as const;
const SPILL_FROM_MS = 1;
/** m/s from which the front blade casts its snow in an arc; slower, it only rolls off the end. */
const CAST_FROM_MS = 3;
const CAST_FULL_MS = 10;
const BLADE_PER_S = 340 * SPARSE;
/** The share of the front blade's snow that is still running along its face, and the face: its length, and how far it goes right and back per metre. */
const ON_BLADE = 0.3;
const BLADE_LEN_M = 3.3;
const BLADE_ACROSS = 0.95;
const BLADE_AHEAD = 0.31;
const WING_PER_S = 110 * SPARSE;
const TRACK_FROM_MS = 2.5;
const TRACK_PER_S = 240 * SPARSE;
const TRACK_BACK_M = 1.25;

/** The exhaust of vehicles in frost, in one draw call, and the snow they throw up, in the draw call of the skis' spray. */
export class VehicleAir {
  points: THREE.Points | null = null;
  spray: SkiSpray | null = null;
  private pos = new Float32Array(N * 3);
  private vel = new Float32Array(N * 3);
  private size = new Float32Array(N);
  private alpha = new Float32Array(N);
  private grow = new Float32Array(N);
  private peak = new Float32Array(N);
  private life = new Float32Array(N).fill(1);
  private age = new Float32Array(N).fill(1);
  private next = 0;
  private eye = new THREE.Vector3();
  private running = false;

  mount(scene: THREE.Scene): void {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, breathMaterial(MAX_PX));
    this.points.name = "vehicleAir";
    this.points.frustumCulled = false;
    this.points.renderOrder = 13;
    this.points.visible = false;
    scene.add(this.points);
  }

  /** Call every frame for a vehicle whose engine runs; `y` is the ground under it. `soft`: it drives on loose snow. */
  run(kind: VehicleKind | ShapeKind, x: number, y: number, z: number, yaw: number, speed: number, soft: boolean, dt: number): void {
    if (!this.running || dt <= 0) return;
    const near = 1 - Math.hypot(x - this.eye.x, z - this.eye.z) / SEEN_M;
    if (near <= 0) return;
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    const vx = -sin * speed,
      vz = -cos * speed;
    const fast = Math.abs(speed);
    const pipe = PIPES[kind as ShapeKind];
    const cold = frost();
    const torn = Math.min(1, fast / TORN_MS);
    if (pipe && cold > 0 && Math.random() < EXHAUST_PER_S * (1 - torn) * dt) {
      const [r, u, b] = pipe;
      const i = this.start(x + cos * r + sin * b, y + u, z - sin * r + cos * b);
      const out = b > 0 ? 1.3 : 0;
      this.push(i, vx * 0.5 + sin * out, 0.12, vz * 0.5 + cos * out, 0.5);
      this.shape(i, 0.2, 1.2 - 0.4 * torn, EXHAUST_LIFE_S * (1 - 0.6 * torn), (0.85 - 0.3 * torn) * (0.35 + 0.65 * cold));
    }
    if (!this.spray) return;
    const cloud = CLOUDS[kind as ShapeKind];
    if (cloud && fast > CLOUD_FROM_MS) {
      const back = Math.sign(speed) * cloud[1];
      for (let n = this.clods(CLOUD_PER_S * Math.min(1, fast / 14) * dt); n > 0; n--) {
        const r = (Math.random() * 2 - 1) * cloud[0];
        this.spray.clod(
          x + cos * r + sin * back,
          y + 0.15,
          z - sin * r + cos * back,
          vx * 0.7 + (Math.random() - 0.5) * 3,
          0.6 + Math.random() * 2.2,
          vz * 0.7 + (Math.random() - 0.5) * 3,
          0.7 + Math.random() * 0.7,
          0.09 + Math.random() * 0.12,
        );
      }
    }
    if (kind === "plow" && speed > SPILL_FROM_MS) this.ploughed(x, z, cos, sin, vx, vz, speed, dt);
    if (kind === "snowmobile" && fast > TRACK_FROM_MS) {
      const back = Math.sign(speed) * TRACK_BACK_M;
      for (let n = this.clods(TRACK_PER_S * Math.min(1, fast / 12) * (soft ? 1 : 0.35) * dt); n > 0; n--) {
        const r = (Math.random() - 0.5) * 0.4;
        this.spray.clod(
          x + cos * r + sin * back,
          y + 0.12,
          z - sin * r + cos * back,
          vx * 0.6 + (Math.random() - 0.5) * 1.8,
          0.8 + Math.random() * (1 + fast * 0.14),
          vz * 0.6 + (Math.random() - 0.5) * 1.8,
          0.4 + Math.random() * 0.5,
          0.06 + Math.random() * 0.08,
        );
      }
    }
  }

  /**
   * The front blade's snow runs along it to the trailing end and leaves there as one sheet, forward and to the right;
   * the side blade rolls what lands beside the lorry off its rear end, low.
   */
  private ploughed(x: number, z: number, cos: number, sin: number, vx: number, vz: number, speed: number, dt: number): void {
    const spray = this.spray!;
    const deep = 0.6 + 0.6 * wx.powder;
    const moving = Math.min(1, (speed - SPILL_FROM_MS) / 3);
    const cast = Math.min(1, Math.max(0, (speed - CAST_FROM_MS) / (CAST_FULL_MS - CAST_FROM_MS)));
    const out = speed * (0.16 + 0.62 * cast);
    const lift = speed * 0.32 * cast;
    const loose = 0.25 + 0.5 * (1 - cast);
    // the blades are metres from the middle of the lorry, where the road is higher or lower on a hill
    const bladeY = spray.heightAt(x + cos * BLADE_END[0] + sin * BLADE_END[1], z - sin * BLADE_END[0] + cos * BLADE_END[1]);
    const wingY = spray.heightAt(x + cos * WING_END[0] + sin * WING_END[1], z - sin * WING_END[0] + cos * WING_END[1]);
    for (let n = this.clods(BLADE_PER_S * moving * deep * dt); n > 0; n--) {
      const high = Math.random();
      if (Math.random() < ON_BLADE) {
        const along = Math.random() * BLADE_LEN_M;
        const r = BLADE_END[0] - along * BLADE_ACROSS;
        const b = BLADE_END[1] - along * BLADE_AHEAD - 0.12;
        const run = speed * 0.45;
        spray.clod(
          x + cos * r + sin * b,
          bladeY + 0.08 + high * 0.5,
          z - sin * r + cos * b,
          vx + (cos * BLADE_ACROSS + sin * BLADE_AHEAD) * run,
          0.4 + high * 1.1,
          vz + (-sin * BLADE_ACROSS + cos * BLADE_AHEAD) * run,
          0.22 + Math.random() * 0.16,
          0.045 + Math.random() * 0.04,
        );
        continue;
      }
      const along = Math.random() * 0.45;
      const r = BLADE_END[0] - along * BLADE_ACROSS;
      const b = BLADE_END[1] - along * BLADE_AHEAD;
      const side = out * (0.78 + 0.34 * high) + (Math.random() - 0.5) * loose;
      const on = (Math.random() - 0.5) * loose;
      spray.clod(
        x + cos * r + sin * b,
        bladeY + 0.1 + high * (0.25 + 0.75 * cast),
        z - sin * r + cos * b,
        vx * 0.78 + cos * side - sin * on,
        0.3 + lift * (0.45 + 0.7 * high) + Math.random() * 0.4,
        vz * 0.78 - sin * side - cos * on,
        0.5 + 0.5 * cast + Math.random() * 0.3,
        0.045 + Math.random() * 0.045 + 0.04 * (1 - high),
      );
    }
    for (let n = this.clods(WING_PER_S * moving * deep * dt); n > 0; n--) {
      const along = Math.random();
      const r = WING_END[0] - along * 0.14;
      const b = WING_END[1] - along * 0.7;
      const side = speed * 0.18 + Math.random() * 0.9;
      const on = (Math.random() - 0.5) * 0.6;
      spray.clod(
        x + cos * r + sin * b,
        wingY + 0.05 + Math.random() * 0.45,
        z - sin * r + cos * b,
        vx * 0.5 + cos * side - sin * on,
        0.2 + Math.random() * (0.6 + speed * 0.07),
        vz * 0.5 - sin * side - cos * on,
        0.35 + Math.random() * 0.4,
        0.07 + Math.random() * 0.07,
      );
    }
  }

  private clods(wanted: number): number {
    return Math.floor(wanted + Math.random());
  }

  private start(x: number, y: number, z: number): number {
    const i = this.next;
    this.next = (this.next + 1) % N;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.age[i] = 0;
    return i;
  }

  private push(i: number, vx: number, vy: number, vz: number, spread: number): void {
    this.vel[i * 3] = vx + (Math.random() - 0.5) * spread;
    this.vel[i * 3 + 1] = vy * (0.7 + Math.random() * 0.6);
    this.vel[i * 3 + 2] = vz + (Math.random() - 0.5) * spread;
  }

  private shape(i: number, size: number, grow: number, life: number, peak: number): void {
    this.size[i] = size;
    this.grow[i] = grow / life;
    this.life[i] = life * (0.75 + Math.random() * 0.5);
    this.peak[i] = peak * (0.75 + Math.random() * 0.5);
  }

  update(dt: number, camera: THREE.PerspectiveCamera, viewportH: number, indoors: boolean): void {
    const points = this.points;
    if (!points) return;
    this.eye.copy(camera.position);
    this.running = dt > 0 && !indoors;
    if (dt > 0) points.visible = this.step(dt) && !indoors;
    if (!points.visible) return;
    const { position, aSize, aAlpha } = points.geometry.attributes;
    position.needsUpdate = aSize.needsUpdate = aAlpha.needsUpdate = true;
    (points.material as THREE.ShaderMaterial).uniforms.uScale.value = viewportH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  }

  private step(dt: number): boolean {
    const drift = 0.25 * Math.min(1, wx.windMs / 4);
    const damp = Math.exp(-1.3 * dt);
    let any = false;
    for (let i = 0; i < N; i++) {
      const life = this.life[i];
      if (this.age[i] >= life) {
        this.alpha[i] = 0;
        continue;
      }
      any = true;
      this.age[i] += dt;
      const k = Math.min(1, this.age[i] / life);
      const at = i * 3;
      this.vel[at] = this.vel[at] * damp + wx.windX * drift * dt;
      this.vel[at + 1] = this.vel[at + 1] * damp + RISE * dt;
      this.vel[at + 2] = this.vel[at + 2] * damp + wx.windZ * drift * dt;
      this.pos[at] += this.vel[at] * dt;
      this.pos[at + 1] += this.vel[at + 1] * dt;
      this.pos[at + 2] += this.vel[at + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      this.alpha[i] = this.peak[i] * Math.min(1, k * 14) * (1 - k);
    }
    return any;
  }
}

export const vehicleAir = new VehicleAir();
