import * as THREE from "three";
import type { SimState } from "../sim";
import { onBoard } from "../sim/board";
import { lowGradeUniforms } from "../render/lowGrade";
import { BOARD_SKID_YAW } from "../npc/equipment";
import { LOW_END } from "../ui/device";
import { artMaterial } from "../art/hooks";

const SPRAY = LOW_END ? 160 : 640;
const DUST = LOW_END ? 30 : 110;
const N = SPRAY + DUST;
const G = 9.81;

export class SkiSpray {
  readonly points: THREE.Points;
  private pos = new Float32Array(N * 3);
  private size = new Float32Array(N);
  private alpha = new Float32Array(N);
  private vel = new Float32Array(N * 3);
  private age = new Float32Array(N).fill(1);
  private life = new Float32Array(N).fill(1);
  private base = new Float32Array(N);
  private peak = new Float32Array(N);
  private nextS = 0;
  private nextD = SPRAY;
  private accS = 0;
  private accD = 0;
  private airT = 0;
  private wasAir = false;
  private stopCooldown = 0;
  private wasPlough = false;
  private mat: THREE.ShaderMaterial;
  private snowfall: THREE.Object3D | null | undefined;
  private live = 0;

  constructor(
    private scene: THREE.Scene,
    readonly heightAt: (x: number, z: number) => number,
  ) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, lowGradeUniforms(), { uScale: { value: 400 }, uBright: { value: 1 } }]),
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        uniform float uScale;
        varying float vA;
        #include <fog_pars_vertex>
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          float d = max(-mvPosition.z, 0.3);
          gl_PointSize = clamp(uScale * aSize / d, 0.0, 32.0);
          // anything right at the lens would be a blurry blob: fade it in over 1..3 m
          vA = aAlpha * smoothstep(1.0, 3.0, d);
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform float uBright;
        varying float vA;
        #include <fog_pars_fragment>
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.1, length(c));
          gl_FragColor = vec4(vec3(0.93, 0.96, 1.0) * uBright, a * a * vA);
          #include <fog_linear_fragment>
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    this.mat.userData.clods = SPRAY;
    artMaterial("skiSpray", this.mat);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 13;
    this.points.name = "ski-spray";
    this.points.visible = false;
    scene.add(this.points);
  }

  private spawn(i: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, alpha: number): void {
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.age[i] = 0;
    this.life[i] = life;
    this.base[i] = size;
    this.peak[i] = alpha;
  }

  /** One clod of snow from something else than skis. */
  clod(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number): void {
    const i = this.nextS;
    this.nextS = (this.nextS + 1) % SPRAY;
    this.spawn(i, x, y, z, vx, vy, vz, life, size, 0.45 + Math.random() * 0.3);
    this.live = Math.max(1, this.live);
  }

  private spray(
    x: number,
    y: number,
    z: number,
    dirX: number,
    dirZ: number,
    power: number,
    carryX: number,
    carryZ: number,
    scatter = 1,
    life = 0.4 + Math.random() * 0.6,
  ): void {
    const i = this.nextS;
    this.nextS = (this.nextS + 1) % SPRAY;
    const sp = (1 + Math.random() * 2.8) * power;
    const jx = (Math.random() - 0.5) * 1.6 * scatter,
      jz = (Math.random() - 0.5) * 1.6 * scatter;
    this.spawn(
      i,
      x + (Math.random() - 0.5) * 0.5 * scatter,
      y + 0.08,
      z + (Math.random() - 0.5) * 0.5 * scatter,
      dirX * sp + carryX + jx,
      1 + Math.random() * 2.6 * power,
      dirZ * sp + carryZ + jz,
      life,
      0.04 + Math.random() * 0.07,
      0.3 + Math.random() * 0.3,
    );
  }

  /** A sheet of snow off a cutting edge: everything leaves at about the same angle and only the speed differs, so it opens like a fan. */
  private fan(x: number, y: number, z: number, dirX: number, dirZ: number, power: number, carryX: number, carryZ: number): void {
    const i = this.nextS;
    this.nextS = (this.nextS + 1) % SPRAY;
    const k = Math.sqrt(Math.random());
    const out = (0.5 + 3.4 * k) * power;
    const loose = 0.35 * power;
    this.spawn(
      i,
      x,
      y + 0.03,
      z,
      dirX * out + carryX + (Math.random() - 0.5) * loose,
      (0.5 + 2.7 * k) * power + (Math.random() - 0.5) * loose,
      dirZ * out + carryZ + (Math.random() - 0.5) * loose,
      0.35 + 0.5 * k * power,
      0.04 + Math.random() * 0.055,
      0.45 + Math.random() * 0.4,
    );
  }

  update(dt: number, s: SimState, camera: THREE.PerspectiveCamera, viewportH: number): void {
    if (dt <= 0) return;
    const p = s.player;
    const skiing = p.mode === "ski" && !p.butt && !s.interior && !s.stats.xcSkis;
    const sp = Math.hypot(p.vx, p.vz);
    if (skiing) {
      this.stopCooldown = Math.max(0, this.stopCooldown - dt);
      const rx = Math.cos(p.yaw),
        rz = -Math.sin(p.yaw);
      const lat = sp > 0.5 ? (p.vx * rx + p.vz * rz) / sp : 0;
      const slip = Math.min(1, Math.max(0, (Math.abs(lat) - 0.12) / 0.3));
      const grounded = p.grounded;
      const hardStop = grounded && p.plough && !onBoard(s) && !this.wasPlough && sp > 7.5 && this.stopCooldown <= 0;
      this.wasPlough = grounded && !!p.plough;
      if (hardStop) {
        const n = LOW_END ? 8 : 24;
        const fx = -Math.sin(p.yaw),
          fz = -Math.cos(p.yaw);
        for (const side of [-1, 1])
          for (let k = 0; k < n / 2; k++)
            this.spray(
              p.x + rx * side * 0.34,
              p.y,
              p.z + rz * side * 0.34,
              rx * side - fx * 0.28,
              rz * side - fz * 0.28,
              1.0,
              p.vx * 0.35,
              p.vz * 0.35,
              1,
              0.28 + Math.random() * 0.12,
            );
        this.stopCooldown = 0.55;
      }
      if (grounded && sp > 4) {
        const carve = Math.abs(p.steer) * Math.min(1, Math.max(0, (sp - 5) / 10)) * (1 - slip);
        const amt = Math.max(slip * Math.min(1, sp / 10), carve * 0.6, p.plough ? 0.35 * Math.min(1, sp / 8) : 0);
        this.accS += amt * (LOW_END ? 130 : 480) * dt * (p.pisteId ? 1 : 1.5);
        const board = onBoard(s);
        const skid = board && p.plough;
        const lean = Math.abs(lat) > 0.04 ? Math.sign(lat) : -Math.sign(p.steer || 1);
        const swing = skid ? p.yaw + BOARD_SKID_YAW : p.yaw;
        const ax = Math.sin(swing),
          az = Math.cos(swing);
        const power = Math.min(1.15, 0.35 + amt * 0.8);
        const carry = 0.55 + 0.2 * slip;
        while (this.accS >= 1) {
          this.accS -= 1;
          const side = p.plough && !board ? (Math.random() < 0.5 ? -1 : 1) : lean;
          const ox = skid ? p.vx / sp : rx * side,
            oz = skid ? p.vz / sp : rz * side;
          const along = -0.35 + Math.random() * 1.1;
          const off = skid ? 0.1 : board ? 0.12 : 0.24;
          this.fan(p.x + ox * off + ax * along, p.y, p.z + oz * off + az * along, ox, oz, power, p.vx * carry, p.vz * carry);
        }
      } else this.accS = 0;
      if (!grounded) this.airT += dt;
      else {
        if (this.wasAir && this.airT > 0.3) {
          const n = Math.min(LOW_END ? 20 : 70, Math.round(16 + this.airT * 40));
          for (let k = 0; k < n; k++) {
            const a = Math.random() * Math.PI * 2;
            this.spray(p.x, p.y, p.z, Math.cos(a), Math.sin(a), 0.7, p.vx * 0.5, p.vz * 0.5);
          }
        }
        this.airT = 0;
      }
      this.wasAir = !grounded;
      const u = Math.min(1, Math.max(0, (sp - 9) / 14));
      if (u > 0 && sp > 1) {
        this.accD += u * (LOW_END ? 25 : 90) * dt;
        const fx = p.vx / sp,
          fz = p.vz / sp;
        const cam = camera.position;
        while (this.accD >= 1) {
          this.accD -= 1;
          const i = this.nextD;
          this.nextD = this.nextD + 1 >= N ? SPRAY : this.nextD + 1;
          const ahead = 6 + Math.random() * 16,
            side = (Math.random() - 0.5) * 12;
          const x = cam.x + fx * ahead - fz * side,
            z = cam.z + fz * ahead + fx * side;
          const y = Math.max(this.heightAt(x, z) + 0.2, cam.y - 1.5 + Math.random() * 3.5);
          this.spawn(
            i,
            x,
            y,
            z,
            (Math.random() - 0.5) * 0.6,
            -0.15 - Math.random() * 0.3,
            (Math.random() - 0.5) * 0.6,
            1.4 + Math.random(),
            0.02 + Math.random() * 0.03,
            0.35 + Math.random() * 0.35,
          );
        }
      } else this.accD = 0;
    } else {
      this.accS = this.accD = 0;
      this.airT = 0;
      this.wasAir = false;
      this.wasPlough = false;
      if (this.live === 0) {
        this.points.visible = false;
        return;
      }
    }

    let live = 0;
    const dragK = Math.exp(-2.6 * dt);
    for (let i = 0; i < N; i++) {
      const life = this.life[i];
      let a = this.age[i];
      if (a >= life) {
        if (this.alpha[i] !== 0) this.alpha[i] = 0;
        continue;
      }
      a += dt;
      this.age[i] = a;
      const k = a / life;
      const j = i * 3;
      if (i < SPRAY) {
        this.vel[j] *= dragK;
        this.vel[j + 2] *= dragK;
        this.vel[j + 1] = this.vel[j + 1] * dragK - G * 0.55 * dt;
        this.size[i] = this.base[i] * (1 + 1.8 * k);
        this.alpha[i] = a >= life ? 0 : this.peak[i] * (1 - k) * (1 - k);
      } else {
        this.size[i] = this.base[i];
        this.alpha[i] = a >= life ? 0 : this.peak[i] * Math.min(1, k * 5) * Math.min(1, (1 - k) * 3);
      }
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      live++;
    }
    this.points.visible = live > 0 || this.live > 0;
    this.live = live;
    if (!this.points.visible) return;
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    const u = this.mat.uniforms;
    u.uScale.value = viewportH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    if (this.snowfall === undefined) this.snowfall = this.scene.getObjectByName("snowfall") ?? null;
    const sm = (this.snowfall as THREE.Points | null)?.material as THREE.ShaderMaterial | undefined;
    u.uBright.value = sm?.uniforms?.uBright ? sm.uniforms.uBright.value : 1;
  }
}
