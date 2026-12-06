/**
 * Snow puffs: a small burst of powder kicked up where a body hits the snow (falls, knockdowns, hits).
 * The grounded replacement for the old comic "POW!" bursts. A fixed pool of soft sprites.
 */
import * as THREE from "three";

const POOL = 64;

interface Puff {
  s: THREE.Sprite;
  t: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
}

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
      s.visible = false;
      this.group.add(s);
      this.puffs.push({ s, t: 0, life: 1, vx: 0, vy: 0, vz: 0, size: 1 });
    }
    parent.add(this.group);
  }

  /**
   * A puff at ground level under (x, z) (or at height `atY`, e.g. a snowball bursting on a wall).
   * amount ~0.5 (small) .. 1.5 (a body slamming down at speed).
   */
  spawn(x: number, z: number, amount = 1, dirX = 0, dirZ = 0, atY?: number): void {
    if (!Number.isFinite(x + z + amount)) return;
    const y = atY !== undefined && Number.isFinite(atY) ? atY - 0.15 : this.heightAt(x, z);
    if (!Number.isFinite(y)) return;
    const n = Math.max(3, Math.min(9, Math.round(3 + amount * 4)));
    for (let i = 0; i < n; i++) {
      const p = this.puffs[this.next++ % POOL];
      const a = Math.random() * Math.PI * 2;
      const r = 0.2 + Math.random() * 0.35;
      const sp = (0.5 + Math.random() * 0.9) * (0.6 + amount * 0.4);
      p.s.position.set(x + Math.cos(a) * r, y + 0.15 + Math.random() * 0.2, z + Math.sin(a) * r);
      p.vx = Math.cos(a) * sp + dirX * 0.3;
      p.vz = Math.sin(a) * sp + dirZ * 0.3;
      p.vy = 0.4 + Math.random() * 0.8 * amount;
      p.t = 0;
      p.life = 0.7 + Math.random() * 0.6;
      p.size = (0.35 + Math.random() * 0.35) * (0.7 + amount * 0.3);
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
      const drag = Math.exp(-3 * dt);
      p.vx *= drag;
      p.vz *= drag;
      p.vy = p.vy * drag - 0.6 * dt;
      p.s.position.x += p.vx * dt;
      p.s.position.y += p.vy * dt;
      p.s.position.z += p.vz * dt;
      const sz = p.size * (0.6 + 1.2 * Math.sqrt(u));
      p.s.scale.set(sz, sz, 1);
      (p.s.material as THREE.SpriteMaterial).opacity = 0.55 * (1 - u) * Math.min(1, u * 8);
    }
  }
}
