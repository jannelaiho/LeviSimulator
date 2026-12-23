import * as THREE from "three";
import { wx } from "../weather/state";
import { artMaterial } from "../art/hooks";

const POOL = 64;
export const PUFF_UP_M = 0.15;

interface Puff {
  s: THREE.Sprite;
  t: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  /** A lump of snow that flies and falls; the rest is the powder that hangs where it hit. */
  crumb: boolean;
  floor: number;
}

const FALL = 8;
const CRUMB_SHARE = 0.55;
const RISE_MS = 0.35;
const DRIFT = 0.12;

function softTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, "rgba(255,255,255,0.9)");
  gr.addColorStop(0.45, "rgba(255,255,255,0.45)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class SnowPuffs {
  readonly group = new THREE.Group();
  private puffs: Puff[] = [];
  private next = 0;

  constructor(
    parent: THREE.Object3D,
    private heightAt: (x: number, z: number) => number,
  ) {
    this.group.name = "snow-puffs";
    const map = softTexture();
    for (let i = 0; i < POOL; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: 0xf2f6fb, transparent: true, depthWrite: false, opacity: 0 }));
      artMaterial("snowPuffs", s.material);
      s.visible = false;
      this.group.add(s);
      this.puffs.push({ s, t: 0, life: 1, vx: 0, vy: 0, vz: 0, size: 1, crumb: false, floor: 0 });
    }
    parent.add(this.group);
  }

  spawn(x: number, z: number, amount = 1, dirX = 0, dirZ = 0, atY?: number): void {
    const n = Math.max(5, Math.min(10, Math.round(4 + amount * 5)));
    this.burst(x, z, amount, dirX, dirZ, atY, n, Math.round(n * CRUMB_SHARE));
  }

  /** Powder smoke of a gun: no lumps of snow in it. */
  smoke(x: number, y: number, z: number, amount: number): void {
    this.burst(x, z, amount, 0, 0, y, 3, 0);
  }

  private burst(x: number, z: number, amount: number, dirX: number, dirZ: number, atY: number | undefined, n: number, crumbs: number): void {
    if (!Number.isFinite(x + z + amount)) return;
    const ground = this.heightAt(x, z);
    const y = atY !== undefined && Number.isFinite(atY) ? atY - PUFF_UP_M : ground;
    if (!Number.isFinite(y)) return;
    const turn = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const p = this.puffs[this.next++ % POOL];
      const crumb = i < crumbs;
      const a = turn + ((i + Math.random() * 0.7) / (crumb ? crumbs : n - crumbs)) * Math.PI * 2;
      const r = crumb ? 0.05 : 0.09 + 0.06 * amount;
      const sp = crumb ? 0.9 + Math.random() * (0.9 + 0.5 * amount) : 0.25 + 0.2 * amount;
      p.crumb = crumb;
      p.floor = Number.isFinite(ground) ? Math.min(y, ground) : y;
      p.s.position.set(x + Math.cos(a) * r, y + PUFF_UP_M + Math.random() * 0.06, z + Math.sin(a) * r);
      p.vx = Math.cos(a) * sp + dirX * (crumb ? 0.5 : 0.3);
      p.vz = Math.sin(a) * sp + dirZ * (crumb ? 0.5 : 0.3);
      p.vy = crumb ? 1.3 + Math.random() * (0.8 + amount) : RISE_MS * (0.7 + Math.random() * 0.6 + amount * 0.5);
      p.t = 0;
      p.life = crumb ? 1.2 : 0.7 + Math.random() * 0.5;
      p.size = crumb ? 0.12 + Math.random() * 0.1 : (0.32 + Math.random() * 0.22) * (0.7 + amount * 0.45);
      p.s.material.rotation = crumb ? a : (Math.random() - 0.5) * 0.9;
      p.s.visible = true;
    }
  }

  update(dt: number): void {
    if (!(dt > 0)) return;
    for (const p of this.puffs) {
      if (!p.s.visible) continue;
      p.t += dt;
      const u = p.t / p.life;
      if (u >= 1) {
        p.s.visible = false;
        continue;
      }
      if (p.crumb) p.vy -= FALL * dt;
      else {
        const k = 1 - Math.exp(-4 * dt);
        p.vx += (wx.windX * DRIFT - p.vx) * k;
        p.vz += (wx.windZ * DRIFT - p.vz) * k;
        p.vy *= 1 - k * 0.6;
      }
      p.s.position.x += p.vx * dt;
      p.s.position.y += p.vy * dt;
      p.s.position.z += p.vz * dt;
      if (p.crumb && p.vy < 0 && p.s.position.y < p.floor) {
        p.s.visible = false;
        continue;
      }
      const sz = p.crumb ? p.size * Math.min(1, (1 - u) * 3) : p.size * (0.45 + 1.15 * Math.sqrt(u));
      p.s.scale.set(sz, sz, 1);
      p.s.material.opacity = p.crumb ? 0.55 : 0.55 * (1 - u) * Math.min(1, 0.4 + u * 8);
    }
  }
}
