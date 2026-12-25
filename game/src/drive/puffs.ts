import * as THREE from "three";
import { artMaterial } from "../art/hooks";

const SNOW_POOL = 30;
const SMOKE_POOL = 36;
const SNOW_M = { from: 0.2, grow: 0.55 };
const SMOKE_M = { from: 0.6, grow: 2.8 };
/** Snow blown off a moving car is gone before it has fallen this far behind, so it never drifts into the camera. */
const TRAIL_M = 3.5;
const CARRIED = 0.3;

interface Puff {
  s: THREE.Sprite;
  m: THREE.SpriteMaterial;
  t: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  size: typeof SNOW_M;
}

function softTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,0.9)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** The snow a vehicle throws off and the smoke of a wrecked one. They look different in every art style, so each has its own sprites. */
export class CarPuffs {
  private snowPuffs: Puff[] = [];
  private smokePuffs: Puff[] = [];
  private nextSnow = 0;
  private nextSmoke = 0;

  constructor(parent: THREE.Object3D) {
    const map = softTexture();
    const add = (list: Puff[], n: number, size: typeof SNOW_M, snow: boolean) => {
      for (let i = 0; i < n; i++) {
        const m = new THREE.SpriteMaterial({ map, color: snow ? 0xf4f8ff : 0x55585e, transparent: true, depthWrite: false, opacity: 0 });
        m.userData.spray = snow;
        if (snow) artMaterial("snowPuffs", m);
        const s = new THREE.Sprite(m);
        s.visible = false;
        parent.add(s);
        list.push({ s, m, t: 0, life: 1, vx: 0, vy: 0, vz: 0, size });
      }
    };
    add(this.snowPuffs, SNOW_POOL, SNOW_M, true);
    add(this.smokePuffs, SMOKE_POOL, SMOKE_M, false);
  }

  snow(at: THREE.Vector3, vx: number, vy: number, vz: number, life: number): void {
    this.start(this.snowPuffs[this.nextSnow++ % SNOW_POOL], at, vx, vy, vz, life * (0.7 + Math.random() * 0.6));
  }

  /** `vx`, `vz` is the vehicle's own speed. */
  blownOff(at: THREE.Vector3, vx: number, vz: number): void {
    const speed = Math.max(1, Math.hypot(vx, vz));
    const side = (Math.random() - 0.5) * 3;
    const life = (TRAIL_M / ((1 - CARRIED) * speed)) * (0.6 + Math.random() * 0.4);
    this.start(
      this.snowPuffs[this.nextSnow++ % SNOW_POOL],
      at,
      vx * CARRIED - (vz / speed) * side,
      1.6 + Math.random() * 1.8,
      vz * CARRIED + (vx / speed) * side,
      life,
    );
  }

  smoke(at: THREE.Vector3, color: number): void {
    const p = this.smokePuffs[this.nextSmoke++ % SMOKE_POOL];
    this.start(p, at, (Math.random() - 0.5) * 0.6, 1.1 + Math.random() * 0.6, (Math.random() - 0.5) * 0.6, 1.6 + Math.random());
    p.m.color.setHex(color);
  }

  update(dt: number): void {
    this.move(this.snowPuffs, dt);
    this.move(this.smokePuffs, dt);
  }

  private start(p: Puff, at: THREE.Vector3, vx: number, vy: number, vz: number, life: number): void {
    p.s.position.copy(at);
    p.s.visible = true;
    p.t = 0;
    p.life = life;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
  }

  private move(list: Puff[], dt: number): void {
    for (const p of list) {
      if (!p.s.visible) continue;
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) {
        p.s.visible = false;
        continue;
      }
      p.s.position.x += p.vx * dt;
      p.s.position.y += p.vy * dt;
      p.s.position.z += p.vz * dt;
      p.s.scale.setScalar(p.size.from + k * p.size.grow);
      p.m.opacity = 0.55 * (1 - k);
    }
  }
}
