import * as THREE from "three";
import { lyingAt } from "../world/drawnRoofs";
import { placeStuck, stickTo, type StuckAt, type Wearer } from "./stuckSnow";

const POOL = 72;
const LIFE_WALL = 60,
  LIFE_BODY = 22,
  FADE = 6;

function splatTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, 128, 128);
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
  follow: ((m: THREE.Object3D) => boolean) | null;
  worn: { by: Wearer; at: StuckAt } | null;
}

/** A patch bent round a body, so that its sides do not stand out in the air. */
function bentPatch(): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 6, 1);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setZ(i, -0.6 * p.getX(i) ** 2);
  g.computeVertexNormals();
  return g;
}

const _n = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _z = new THREE.Vector3(0, 0, 1);

export class Splats {
  readonly group = new THREE.Group();
  private list: Splat[] = [];
  private next = 0;
  private geo = new THREE.PlaneGeometry(1, 1);
  private bent = bentPatch();
  private tex = splatTexture();
  readonly stats = { made: 0, walls: 0, bodies: 0, cars: 0, ground: 0 };

  constructor(scene: THREE.Scene) {
    this.group.name = "snowball-splats";
    scene.add(this.group);
    this.putShaderInScene();
  }

  private putShaderInScene(): void {
    const { m } = this.take();
    m.visible = false;
    this.group.add(m);
    this.next = 0;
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
      sp = { m: new THREE.Mesh(this.geo, mat), mat, t: 0, life: 1, follow: null, worn: null };
      sp.m.renderOrder = 2;
      sp.m.frustumCulled = true;
      this.list.push(sp);
    }
    this.next++;
    if (sp.m.parent) sp.m.removeFromParent();
    sp.t = 0;
    sp.follow = null;
    sp.worn = null;
    sp.m.geometry = this.geo;
    sp.mat.opacity = 1;
    sp.m.visible = true;
    sp.m.position.set(0, 0, 0);
    sp.m.quaternion.identity();
    return sp;
  }

  surface(x: number, y: number, z: number, n: THREE.Vector3, size: number, kind: "wall" | "car" | "ground"): void {
    const sp = this.take();
    _n.copy(n).normalize();
    _q.setFromUnitVectors(_z, _n);
    sp.m.quaternion.copy(_q).multiply(new THREE.Quaternion().setFromAxisAngle(_z, Math.random() * 6.28));
    sp.m.position.set(x + _n.x * 0.02, lyingAt(x, y, z) + _n.y * 0.02, z + _n.z * 0.02);
    sp.m.scale.set(size * (0.9 + Math.random() * 0.25), size * (0.8 + Math.random() * 0.25), 1);
    sp.life = LIFE_WALL;
    this.group.add(sp.m);
    this.stats.made++;
    if (kind === "wall") this.stats.walls++;
    else if (kind === "car") this.stats.cars++;
    else this.stats.ground++;
  }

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

  /** Snow on another player, at height `y` on the side that (`nx`, `nz`) points to. */
  onFriend(by: Wearer, y: number, nx: number, nz: number, size: number): void {
    const sp = this.take();
    sp.worn = { by, at: stickTo(by, y, nx, nz, size * 0.8) };
    sp.m.geometry = this.bent;
    sp.m.scale.setScalar(size * 0.8);
    sp.life = LIFE_BODY;
    placeStuck(sp.m, by, sp.worn.at);
    this.group.add(sp.m);
    this.stats.made++;
    this.stats.bodies++;
  }

  /** Call once the other players are drawn; `outside` is false for those who are gone or went in, and their snow with them. */
  followFriends(outside: (w: Wearer) => boolean): void {
    for (const sp of this.list) {
      if (!sp.worn || !sp.m.visible) continue;
      if (outside(sp.worn.by)) placeStuck(sp.m, sp.worn.by, sp.worn.at);
      else {
        sp.m.visible = false;
        sp.m.removeFromParent();
      }
    }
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

export class CamSnow {
  private el: HTMLDivElement;
  private t = 0;
  private life = 0;
  shown = 0;
  constructor(parent: HTMLElement) {
    this.el = document.createElement("div");
    this.el.className = "sb-camsnow";
    this.el.style.cssText = "position:absolute;inset:0;pointer-events:none;opacity:0;visibility:hidden;z-index:3;transition:none";
    parent.append(this.el);
  }
  hit(strength = 1): void {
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
    this.el.style.visibility = "visible";
    this.shown++;
  }
  update(dt: number): void {
    if (this.life <= 0) return;
    this.t += dt;
    const k = 1 - this.t / this.life;
    if (k <= 0) {
      this.life = 0;
      this.el.style.opacity = "0";
      this.el.style.visibility = "hidden";
      return;
    }
    this.el.style.opacity = (0.9 * Math.min(1, k * 1.6)).toFixed(3);
  }
  get on(): boolean {
    return this.life > 0;
  }
}
