/**
 * (snowcar) Snow roost: powder thrown up by spinning / sliding wheels (sim/snowCar.ts v.wspin, v.drift)
 * and the bow wave of a car ploughing through deep powder. A fixed pool of soft sprites; nothing allocated
 * per frame. LOW_END gets a smaller pool and a lower emission rate.
 */
import * as THREE from "three";
import { LOW_END } from "../ui/device";
import type { VehicleState } from "../sim/driveTypes";
import { wheelPositions } from "../sim/vehicle";
import { carTraits } from "../sim/snowCar";
import { SNOWCAR_ENABLED } from "../flags";

const POOL = LOW_END ? 48 : 140;
const RATE = LOW_END ? 45 : 140; // sprites / s at full intensity

interface P {
  s: THREE.Sprite;
  m: THREE.SpriteMaterial;
  t: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
}

function softTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(16, 16, 1, 16, 16, 15);
  gr.addColorStop(0, "rgba(255,255,255,0.95)");
  gr.addColorStop(0.5, "rgba(255,255,255,0.5)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const WP: number[] = [0, 0, 0, 0, 0, 0, 0, 0];

export class Roost {
  readonly group = new THREE.Group();
  private ps: P[] = [];
  private next = 0;
  private acc = 0;
  private live = 0;

  constructor(parent: THREE.Object3D) {
    this.group.name = "roost";
    const map = softTexture();
    for (let i = 0; i < POOL; i++) {
      const m = new THREE.SpriteMaterial({ map, color: 0xf4f7fc, transparent: true, depthWrite: false, opacity: 0 });
      const s = new THREE.Sprite(m);
      s.visible = false;
      s.frustumCulled = false;
      this.group.add(s);
      this.ps.push({ s, m, t: 0, life: 1, vx: 0, vy: 0, vz: 0, size: 0.3 });
    }
    parent.add(this.group);
  }

  /**
   * Emit for one vehicle this frame. ground.heightAt(x, z) = terrain height; road = on ploughed road (less loose snow);
   * ice = lake ice (only a dusting).
   */
  emit(v: VehicleState, dt: number, ground: { heightAt(x: number, z: number): number }, road: boolean, ice: boolean): void {
    if (!SNOWCAR_ENABLED || dt <= 0) return;
    const tr = carTraits(v);
    const wspin = v.wspin ?? 0,
      drift = v.drift ?? 0,
      sink = v.sink ?? 0;
    const spd = Math.hypot(v.vx, v.vz);
    const surf = ice ? 0.25 : road ? 0.45 : 1;
    const iSpin = Math.min(1, Math.max(0, (wspin - 0.6) / 6));
    const iSlide = Math.min(1, Math.max(0, (drift - 1.2) / 6));
    const iPlough = sink > 0.02 ? Math.min(1, spd / 12) * Math.min(1, sink * 6) : 0;
    const k = Math.max(iSpin, iSlide, iPlough * 0.7) * surf;
    if (k < 0.02) return;
    this.acc += RATE * k * dt;
    if (this.acc < 1) return;
    wheelPositions(v, WP);
    const fx = -Math.sin(v.yaw),
      fz = -Math.cos(v.yaw);
    const rx = Math.cos(v.yaw),
      rz = -Math.sin(v.yaw);
    const vs = v.vx * rx + v.vz * rz;
    // which wheels throw: the driven ones when spinning (FWD front, RWD rear, AWD all), all four when sliding
    const drive = tr ? tr.drive : 2;
    const sgn = v.speed < -0.3 ? -1 : 1;
    let n = 0;
    while (this.acc >= 1 && n < 12) {
      this.acc -= 1;
      n++;
      const spin = iSpin >= iSlide;
      let wi = (this.next + n) & 3;
      if (spin && drive === 0)
        wi &= 1; // front pair
      else if (spin && drive === 1) wi |= 2; // rear pair
      const x = WP[wi * 2],
        z = WP[wi * 2 + 1];
      const p = this.ps[this.next++ % POOL];
      const r1 = Math.random() - 0.5,
        r2 = Math.random() - 0.5,
        r3 = Math.random();
      // roost: thrown back off the tyre (harder the faster it spins); slide: sprayed out the side it's sliding to
      const back = spin ? (1.2 + wspin * 0.55) * sgn : 0.6;
      const side = spin ? 0 : Math.sign(vs) * (0.8 + drift * 0.35);
      p.vx = v.vx * 0.55 - fx * back + rx * side + r1 * 1.4;
      p.vz = v.vz * 0.55 - fz * back + rz * side + r2 * 1.4;
      p.vy = 1.1 + r3 * (1.2 + (spin ? wspin * 0.18 : drift * 0.15));
      p.s.position.set(x + r1 * 0.3, ground.heightAt(x, z) + 0.15 - sink * 0.6, z + r2 * 0.3);
      p.t = 0;
      p.life = 0.55 + r3 * 0.6 + k * 0.4;
      p.size = 0.25 + r3 * 0.25 + k * 0.25;
      p.s.visible = true;
      p.m.opacity = 0.8;
    }
    this.live = POOL;
  }

  update(dt: number): void {
    if (!SNOWCAR_ENABLED || this.live <= 0) return;
    let any = 0;
    for (const p of this.ps) {
      if (!p.s.visible) continue;
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) {
        p.s.visible = false;
        continue;
      }
      any++;
      p.vy -= 5.5 * dt;
      const drag = Math.exp(-1.6 * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.s.position.x += p.vx * dt;
      p.s.position.y += p.vy * dt;
      p.s.position.z += p.vz * dt;
      p.s.scale.setScalar(p.size * (1 + k * 3.2));
      p.m.opacity = 0.75 * (1 - k) * (1 - k * 0.3);
    }
    this.live = any;
  }
}
