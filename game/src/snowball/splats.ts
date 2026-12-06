/**
 * (snowball) What a snowball leaves behind: a white splat on walls, windows, cars and clothing that fades over
 * time (pooled decal quads, some following a moving body), and a little snow on the camera after a head hit.
 */
import * as THREE from "three";

const POOL = 72;
/** seconds a splat stays (then fades over the last FADE s) */
const LIFE_WALL = 60,
  LIFE_BODY = 22,
  FADE = 6;

function splatTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, 128, 128);
  // a packed core with clumps thrown outwards: deterministic, so every splat looks the same family
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const blob = (x: number, y: number, r: number, a: number) => {
    const gr = g.createRadialGradient(x, y, r * 0.2, x, y, r);
    gr.addColorStop(0, `rgba(255,255,255,${a})`);
    gr.addColorStop(0.7, `rgba(250,252,255,${a * 0.85})`);
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  blob(64, 64, 30, 0.95);
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2,
      d = 18 + rnd() * 36;
    blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 4 + rnd() * 9, 0.85);
  }
  for (let i = 0; i < 22; i++) {
    const a = rnd() * Math.PI * 2,
      d = 30 + rnd() * 30;
    blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1.5 + rnd() * 2.5, 0.8);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Splat {
  m: THREE.Mesh;
  mat: THREE.MeshLambertMaterial;
  t: number;
  life: number;
  /** follows something that moves (a body, another player): returns false when it's gone */
  follow: ((m: THREE.Object3D) => boolean) | null;
}

const _n = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _z = new THREE.Vector3(0, 0, 1);

export class Splats {
  readonly group = new THREE.Group();
  private list: Splat[] = [];
  private next = 0;
  private geo = new THREE.PlaneGeometry(1, 1);
  private tex = splatTexture();
  /** test counters */
  readonly stats = { made: 0, walls: 0, bodies: 0, cars: 0, ground: 0 };

  constructor(scene: THREE.Scene) {
    this.group.name = "snowball-splats";
    scene.add(this.group);
  }

  private take(): Splat {
    let sp = this.list[this.next % POOL];
    if (!sp) {
      const mat = new THREE.MeshLambertMaterial({
        map: this.tex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        emissive: new THREE.Color("#30384a"),
      });
      sp = { m: new THREE.Mesh(this.geo, mat), mat, t: 0, life: 1, follow: null };
      sp.m.renderOrder = 2;
      sp.m.frustumCulled = true;
      this.list.push(sp);
    }
    this.next++;
    if (sp.m.parent) sp.m.removeFromParent();
    sp.t = 0;
    sp.follow = null;
    sp.mat.opacity = 1;
    sp.m.visible = true;
    sp.m.position.set(0, 0, 0);
    sp.m.quaternion.identity();
    return sp;
  }

  /** A splat stuck on a static surface at (x, y, z) facing normal n (walls, cars, a road). size in metres. */
  surface(x: number, y: number, z: number, n: THREE.Vector3, size: number, kind: "wall" | "car" | "ground"): void {
    const sp = this.take();
    _n.copy(n).normalize();
    _q.setFromUnitVectors(_z, _n);
    sp.m.quaternion.copy(_q).multiply(new THREE.Quaternion().setFromAxisAngle(_z, Math.random() * 6.28));
    sp.m.position.set(x + _n.x * 0.02, y + _n.y * 0.02, z + _n.z * 0.02);
    sp.m.scale.set(size * (0.9 + Math.random() * 0.25), size * (0.8 + Math.random() * 0.25), 1);
    sp.life = LIFE_WALL;
    this.group.add(sp.m);
    this.stats.made++;
    if (kind === "wall") this.stats.walls++;
    else if (kind === "car") this.stats.cars++;
    else this.stats.ground++;
  }

  /**
   * A splat on clothing: parented to `parent` (another player's figure / our avatar) at a local point, or
   * re-placed every frame by `follow` (NPC bodies are instanced, so they have no object of their own).
   */
  body(
    parent: THREE.Object3D | null,
    lx: number,
    ly: number,
    lz: number,
    nx: number,
    nz: number,
    size: number,
    follow: ((m: THREE.Object3D) => boolean) | null = null,
  ): void {
    const sp = this.take();
    _n.set(nx, 0, nz);
    if (_n.lengthSq() < 1e-6) _n.set(0, 0, 1);
    _n.normalize();
    sp.m.quaternion.setFromUnitVectors(_z, _n);
    sp.m.position.set(lx, ly, lz);
    sp.m.scale.set(size * 0.8, size * 0.8, 1);
    sp.life = LIFE_BODY;
    sp.follow = follow;
    (parent ?? this.group).add(sp.m);
    this.stats.made++;
    this.stats.bodies++;
  }

  update(dt: number): void {
    for (const sp of this.list) {
      if (!sp.m.visible) continue;
      sp.t += dt;
      if (sp.t >= sp.life || (sp.follow && !sp.follow(sp.m))) {
        sp.m.visible = false;
        sp.m.removeFromParent();
        continue;
      }
      const left = sp.life - sp.t;
      sp.mat.opacity = left < FADE ? left / FADE : 1;
    }
  }

  /** active splats (tests) */
  get active(): number {
    let n = 0;
    for (const sp of this.list) if (sp.m.visible) n++;
    return n;
  }

  clear(): void {
    for (const sp of this.list) {
      sp.m.visible = false;
      sp.m.removeFromParent();
    }
  }
}

/** A few soft white blotches on the lens after a snowball to the face; gone in a second or so. */
export class CamSnow {
  private el: HTMLDivElement;
  private t = 0;
  private life = 0;
  /** test: how many times it showed */
  shown = 0;
  constructor(parent: HTMLElement) {
    this.el = document.createElement("div");
    this.el.className = "sb-camsnow";
    this.el.style.cssText = "position:absolute;inset:0;pointer-events:none;opacity:0;z-index:3;transition:none";
    parent.append(this.el);
  }
  hit(strength = 1): void {
    // one wet splat across part of the view (white core, a faint blue-grey rim so it reads against snow too),
    // a few flecks around it and a light veil
    const blobs: string[] = [];
    const cx = 30 + Math.random() * 40,
      cy = 28 + Math.random() * 36;
    const R = (20 + Math.random() * 8) * strength;
    const g = (x: number, y: number, r: number, a: number) =>
      `radial-gradient(circle at ${x.toFixed(0)}% ${y.toFixed(0)}%, rgba(250,252,255,${a}) 0, rgba(240,246,252,${(a * 0.9).toFixed(2)}) ${(r * 0.62).toFixed(1)}vmin, rgba(170,188,210,${(a * 0.45).toFixed(2)}) ${(r * 0.86).toFixed(1)}vmin, rgba(255,255,255,0) ${r.toFixed(1)}vmin)`;
    blobs.push(g(cx, cy, R, 0.96));
    for (let i = 0; i < 2; i++) blobs.push(g(cx + (Math.random() - 0.5) * 22, cy + (Math.random() - 0.5) * 18, R * (0.45 + Math.random() * 0.3), 0.92));
    const n = 6 + Math.round(strength * 4);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2,
        d = R * (0.9 + Math.random() * 1.4);
      blobs.push(g(cx + (Math.cos(a) * d * 100) / 160, cy + (Math.sin(a) * d * 100) / 100, 1.5 + Math.random() * 4, 0.9));
    }
    blobs.push("linear-gradient(rgba(255,255,255,.12), rgba(255,255,255,.12))");
    this.el.style.background = blobs.join(",");
    this.life = 1.1 + strength * 0.5;
    this.t = 0;
    this.el.style.opacity = "0.9";
    this.shown++;
  }
  update(dt: number): void {
    if (this.life <= 0) return;
    this.t += dt;
    const k = 1 - this.t / this.life;
    if (k <= 0) {
      this.life = 0;
      this.el.style.opacity = "0";
      return;
    }
    this.el.style.opacity = (0.9 * Math.min(1, k * 1.6)).toFixed(3);
  }
  get on(): boolean {
    return this.life > 0;
  }
}
