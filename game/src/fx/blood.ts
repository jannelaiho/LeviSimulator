/**
 * Blood, kept subtle and realistic (no gore): a few dark droplets on solid hits, a nosebleed trickle
 * that follows the victim for a while, and small dark stains on the snow that fade after a few minutes
 * (capped). A "Blood: on/off" checkbox is added to the sound settings panel (localStorage, default on).
 */
import * as THREE from "three";
import type { World } from "../types";

const KEY = "levisim.blood";
const MAX_DROPS = 260;
const MAX_SPLATS = 110;
const SPLAT_LIFE = 180; // s (≈ 3 game minutes)

interface Drop {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  s: number;
  life: number;
}
interface Splat {
  x: number;
  y: number;
  z: number;
  rot: number;
  size: number;
  age: number;
  /** 0..1 how deep the red is */
  tone: number;
}
interface Bleeder {
  pos: () => THREE.Vector3 | null;
  t: number;
  acc: number;
  lastX: number;
  lastZ: number;
}

function splatTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  // an irregular stain soaked into the snow: soft-edged overlapping blobs, a couple of drips nearby
  const blob = (x: number, y: number, r: number, a: number) => {
    const gr = g.createRadialGradient(x, y, r * 0.2, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${a})`);
    gr.addColorStop(0.7, `rgba(255,255,255,${a * 0.7})`);
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  blob(32, 32, 13, 0.9);
  blob(26, 35, 9, 0.7);
  blob(38, 28, 8, 0.7);
  blob(50, 40, 3, 0.8);
  blob(14, 24, 2.5, 0.8);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function bloodEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

export class BloodFx {
  readonly group = new THREE.Group();
  private drops: Drop[] = [];
  private splats: Splat[] = [];
  private bleeders: Bleeder[] = [];
  private dropMesh: THREE.InstancedMesh;
  private splatMesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private col = new THREE.Color();
  private dirty = true;
  enabled = bloodEnabled();

  constructor(
    scene: THREE.Scene,
    private world: World,
  ) {
    this.group.name = "blood";
    this.dropMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 5, 4), new THREE.MeshLambertMaterial({ color: "#5e0a0d" }), MAX_DROPS);
    this.dropMesh.frustumCulled = false;
    this.dropMesh.count = 0;
    const sm = new THREE.MeshBasicMaterial({
      map: splatTexture(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.splatMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), sm, MAX_SPLATS);
    this.splatMesh.frustumCulled = false;
    this.splatMesh.count = 0;
    this.splatMesh.renderOrder = 2;
    this.splatMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLATS * 3), 3);
    this.group.add(this.dropMesh, this.splatMesh);
    scene.add(this.group);
    mountBloodToggle((on) => {
      this.enabled = on;
      if (!on) this.clear();
    });
  }

  clear(): void {
    this.drops.length = 0;
    this.splats.length = 0;
    this.bleeders.length = 0;
    this.dirty = true;
  }

  /**
   * Droplet burst at (x, y, z) flying mostly along (dx, dz). amount ~ 1 (punch) .. 3 (car / chair).
   */
  burst(x: number, y: number, z: number, dx: number, dz: number, amount = 1): void {
    if (!this.enabled || amount <= 0) return;
    const n = Math.round(2 + amount * 3);
    for (let i = 0; i < n; i++) {
      if (this.drops.length >= MAX_DROPS) this.drops.shift();
      const sp = 0.6 + Math.random() * 1.1 * Math.min(2, amount);
      this.drops.push({
        x,
        y,
        z,
        vx: dx * sp + (Math.random() - 0.5) * 1.0,
        vy: 0.4 + Math.random() * 1.2,
        vz: dz * sp + (Math.random() - 0.5) * 1.0,
        s: 0.01 + Math.random() * 0.014,
        life: 2.5,
      });
    }
    // a small stain below on heavy hits
    if (amount >= 2) this.splat(x + dx * 0.5, z + dz * 0.5, 0.14 + amount * 0.06);
  }

  /** Nosebleed: drips from pos() for `seconds` (pos returns null when the victim is gone). */
  bleed(pos: () => THREE.Vector3 | null, seconds = 20): void {
    if (!this.enabled) return;
    if (this.bleeders.length > 12) this.bleeders.shift();
    this.bleeders.push({ pos, t: seconds, acc: 0, lastX: 1e9, lastZ: 1e9 });
  }

  /** A red splat on the ground. */
  splat(x: number, z: number, size = 0.4): void {
    if (!this.enabled) return;
    if (this.splats.length >= MAX_SPLATS) this.splats.shift();
    this.splats.push({
      x,
      y: this.world.heightAt(x, z) + 0.03,
      z,
      rot: Math.random() * Math.PI * 2,
      size: size * (0.8 + Math.random() * 0.5),
      age: 0,
      tone: 0.75 + Math.random() * 0.25,
    });
    this.dirty = true;
  }

  update(dt: number): void {
    if (dt <= 0 && !this.dirty) return;
    // drops
    let n = 0;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.life -= dt;
      d.vy -= 11 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const g = this.world.heightAt(d.x, d.z);
      if (d.y <= g || d.life <= 0) {
        if (d.y <= g + 0.05 && Math.random() < 0.12) this.splat(d.x, d.z, 0.04 + Math.random() * 0.06);
        this.drops.splice(i, 1);
      }
    }
    for (const d of this.drops) {
      this.m.makeScale(d.s, d.s * 1.4, d.s);
      this.m.setPosition(d.x, d.y, d.z);
      this.dropMesh.setMatrixAt(n++, this.m);
    }
    this.dropMesh.count = n;
    if (n) this.dropMesh.instanceMatrix.needsUpdate = true;

    // nosebleeds
    for (let i = this.bleeders.length - 1; i >= 0; i--) {
      const b = this.bleeders[i];
      b.t -= dt;
      const p = b.t > 0 ? b.pos() : null;
      if (!p) {
        this.bleeders.splice(i, 1);
        continue;
      }
      b.acc += dt * (b.t > 8 ? 2.2 : 1.0);
      while (b.acc > 1) {
        b.acc--;
        if (this.drops.length >= MAX_DROPS) this.drops.shift();
        this.drops.push({
          x: p.x + (Math.random() - 0.5) * 0.05,
          y: p.y,
          z: p.z + (Math.random() - 0.5) * 0.05,
          vx: 0,
          vy: -0.3,
          vz: 0,
          s: 0.008 + Math.random() * 0.008,
          life: 2,
        });
      }
      // a trail of tiny spots where they walk
      if (Math.hypot(p.x - b.lastX, p.z - b.lastZ) > 1.4) {
        b.lastX = p.x;
        b.lastZ = p.z;
        if (Math.random() < 0.3) this.splat(p.x + (Math.random() - 0.5) * 0.3, p.z + (Math.random() - 0.5) * 0.3, 0.04 + Math.random() * 0.04);
      }
    }

    // splats: shrink + lighten in the last minute
    let k = 0;
    for (let i = this.splats.length - 1; i >= 0; i--) {
      const s = this.splats[i];
      s.age += dt;
      if (s.age > SPLAT_LIFE) {
        this.splats.splice(i, 1);
        this.dirty = true;
      }
    }
    if (dt > 0 || this.dirty) {
      for (const s of this.splats) {
        const fade = Math.max(0, Math.min(1, (SPLAT_LIFE - s.age) / 60));
        const grow = Math.min(1, s.age * 6);
        const sz = s.size * (0.6 + 0.4 * grow) * (0.4 + 0.6 * fade);
        this.q.setFromEuler(this.e.set(0, s.rot, 0));
        this.m.compose(this.v.set(s.x, s.y, s.z), this.q, this.sc.set(sz, 1, sz));
        this.splatMesh.setMatrixAt(k, this.m);
        // dark red soaked into the snow -> pale and faint as it fades (snow covers it)
        this.col.setRGB(0.36 + 0.12 * s.tone + 0.5 * (1 - fade), 0.03 + 0.8 * (1 - fade), 0.04 + 0.82 * (1 - fade));
        this.splatMesh.setColorAt(k, this.col);
        k++;
      }
      this.splatMesh.count = k;
      this.splatMesh.instanceMatrix.needsUpdate = true;
      if (this.splatMesh.instanceColor) this.splatMesh.instanceColor.needsUpdate = true;
      this.dirty = false;
    }
  }

  /** debug / tests */
  stats(): { drops: number; splats: number; bleeders: number; enabled: boolean } {
    return { drops: this.drops.length, splats: this.splats.length, bleeders: this.bleeders.length, enabled: this.enabled };
  }
}

/** Adds "Blood" to the sound settings panel (src/ui/audioSettings.ts); retries until the panel exists. */
function mountBloodToggle(onChange: (on: boolean) => void, tries = 0): void {
  const panel = document.querySelector(".snd-panel");
  if (!panel) {
    if (tries < 40) setTimeout(() => mountBloodToggle(onChange, tries + 1), 250);
    return;
  }
  if (panel.querySelector("[data-blood]")) return;
  const row = document.createElement("label");
  row.innerHTML = `Blood<input type="checkbox" data-blood="1">`;
  const hint = panel.querySelector(".hint");
  if (hint) panel.insertBefore(row, hint);
  else panel.append(row);
  const box = row.querySelector("input") as HTMLInputElement;
  box.checked = bloodEnabled();
  box.addEventListener("change", (e) => {
    e.stopPropagation();
    try {
      localStorage.setItem(KEY, box.checked ? "1" : "0");
    } catch {
      /* private mode */
    }
    onChange(box.checked);
  });
}
