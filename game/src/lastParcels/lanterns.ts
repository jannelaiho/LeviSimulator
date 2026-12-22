import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { artMaterial } from "../art/hooks";
import { hash01 } from "../npc/rng";
import { quality } from "../render/quality";
import { LANTERN, type LanternSpot } from "./spots";

const LOW = { reachM: 80, cap: 64 };
const FULL = { reachM: 170, cap: 160 };
const REFRESH_S = 0.1;
const FADE_S = 12;
const POOL_M = 5.6;

const UP = new THREE.Vector3(0, 1, 0);
const _light = new THREE.Color();
const _turn = new THREE.Quaternion();
const _tilt = new THREE.Quaternion();
const _at = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _normal = new THREE.Vector3();

type Paint = (x: number, y: number, z: number, out: THREE.Color) => void;

function painted(geo: THREE.BufferGeometry, paint: Paint): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute("uv");
  const p = g.getAttribute("position");
  const colors = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    paint(p.getX(i), p.getY(i), p.getZ(i), c);
    c.toArray(colors, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

const flat =
  (hex: string): Paint =>
  (_x, _y, _z, out) => {
    out.set(hex);
  };

/** Brightest beside the flame, gone at the rim. */
const candleThrough =
  (flameY: number, reach: number, hot: string): Paint =>
  (_x, y, _z, out) => {
    const k = Math.max(0, 1 - Math.abs(y - flameY) / reach);
    out.set(hot).multiplyScalar(k * k);
  };

const flame = (y: number, r: number, h: number) => painted(new THREE.ConeGeometry(r, h, 5).translate(0, y + h / 2, 0), flat("#ffd890"));

/** Water frozen in a bucket and tipped out before the middle set: thick walls and a torn rim. */
function iceBucket(grow: number): THREE.BufferGeometry {
  const profile = [
    [0.15, 0],
    [0.165, 0.16],
    [0.185, 0.36],
    [0.13, 0.37],
    [0.11, 0.07],
    [0, 0.07],
  ].map(([r, y]) => new THREE.Vector2(r ? r + grow : 0, y));
  const g = new THREE.LatheGeometry(profile, 11);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < 0.3) continue;
    const around = Math.round(((Math.atan2(p.getZ(i), p.getX(i)) + Math.PI * 2) % (Math.PI * 2)) * (11 / (Math.PI * 2))) % 11;
    p.setY(i, p.getY(i) - 0.09 * hash01(around, 5));
  }
  g.computeVertexNormals();
  return g;
}

/** Few triangles but the normals of a ball, so it shades round. */
function roundBall(size: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(size, quality.tier === "low" ? 0 : 1);
  const p = g.getAttribute("position");
  const n = g.getAttribute("normal");
  for (let i = 0; i < p.count; i++) n.setXYZ(i, p.getX(i) / size, p.getY(i) / size, p.getZ(i) / size);
  return g;
}

/** Rings of snowballs stacked with gaps, one candle in the middle. */
function snowballPile(): THREE.BufferGeometry {
  const balls: THREE.BufferGeometry[] = [];
  const rings = [8, 7, 5, 3, 1];
  rings.forEach((n, row) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + (row % 2) * 0.5) / n) * Math.PI * 2;
      const ring = n === 1 ? 0 : 0.36 - row * 0.085;
      const size = 0.1 + 0.018 * hash01(row, i, 3);
      balls.push(
        roundBall(size)
          .rotateY(i * 1.7)
          .translate(Math.cos(a) * ring, 0.09 + row * 0.155, Math.sin(a) * ring),
      );
    }
  });
  return painted(mergeGeometries(balls), flat("#f4f8fc"));
}

const tinCan = () => painted(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 9).translate(0, 0.06, 0), flat("#6d7276"));

const BODY: Record<number, () => THREE.BufferGeometry> = {
  [LANTERN.bucket]: () => painted(iceBucket(0), flat("#a9c4d4")),
  [LANTERN.snowballs]: snowballPile,
  [LANTERN.tin]: tinCan,
};
const LIGHT: Record<number, () => THREE.BufferGeometry> = {
  [LANTERN.bucket]: () => mergeGeometries([painted(iceBucket(0.004), candleThrough(0.13, 0.27, "#ff9a3c")), flame(0.1, 0.02, 0.09)]),
  [LANTERN.snowballs]: () => painted(new THREE.CylinderGeometry(0.06, 0.29, 0.6, 9, 4, true).translate(0, 0.32, 0), candleThrough(0.16, 0.5, "#ffa04a")),
  [LANTERN.tin]: () => mergeGeometries([flame(0.11, 0.055, 0.24), painted(new THREE.ConeGeometry(0.09, 0.17, 6).translate(0, 0.19, 0), flat("#c85a14"))]),
};

function poolTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,160,76,0.95)");
  gr.addColorStop(0.25, "rgba(255,136,54,0.42)");
  gr.addColorStop(0.6, "rgba(255,112,42,0.11)");
  gr.addColorStop(1, "rgba(255,110,40,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Ground {
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
}

export class Lanterns {
  readonly group = new THREE.Group();
  private readonly body: THREE.InstancedMesh[] = [];
  private readonly light: THREE.InstancedMesh[] = [];
  private readonly pool: THREE.InstancedMesh;
  private readonly stand: THREE.Matrix4[] = [];
  private readonly lie: THREE.Matrix4[] = [];
  private readonly glow: Float32Array;
  private readonly shownOf = [0, 0, 0];
  private wait = 0;
  private level = 0;
  private readonly limits = quality.tier === "low" ? LOW : FULL;

  constructor(
    readonly spots: readonly LanternSpot[],
    ground: Ground,
  ) {
    this.group.name = "eve-lanterns";
    this.glow = new Float32Array(spots.length);
    const cap = Math.max(1, Math.min(this.limits.cap, spots.length));
    const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string, order: number, tinted: boolean) => {
      const m = new THREE.InstancedMesh(geo, mat, cap);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (tinted) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      m.renderOrder = order;
      m.name = name;
      this.group.add(m);
      return m;
    };
    const cold = artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#4d5a70" }));
    const lit = artMaterial(
      "sparks",
      new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    for (const kind of Object.values(LANTERN)) {
      this.body.push(mesh(BODY[kind](), cold, `eve-lantern-${kind}`, 0, false));
      this.light.push(mesh(LIGHT[kind](), lit, `eve-candle-${kind}`, 4, true));
    }
    const pools = artMaterial(
      "lampPools",
      new THREE.MeshBasicMaterial({
        map: poolTexture(),
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
    );
    this.pool = mesh(new THREE.PlaneGeometry(POOL_M, POOL_M).rotateX(-Math.PI / 2), pools, "eve-candle-pools", 3, true);

    for (const s of spots) {
      const y = ground.heightAt(s.x, s.z);
      _turn.setFromAxisAngle(UP, s.yaw);
      this.stand.push(new THREE.Matrix4().compose(_at.set(s.x, y - 0.02, s.z), _turn, _scale.setScalar(s.size)));
      _tilt.setFromUnitVectors(UP, ground.normalAt(s.x, s.z, _normal));
      this.lie.push(new THREE.Matrix4().compose(_at.set(s.x, y + 0.06, s.z), _tilt, _scale.setScalar(s.size)));
    }
  }

  get shown(): number {
    return this.pool.count;
  }

  get gone(): boolean {
    return this.level <= 0;
  }

  update(dt: number, time: number, eye: THREE.Vector3, burning: boolean, isDark: (door: number) => boolean): void {
    this.wait -= dt;
    if (this.wait > 0) return;
    const step = (REFRESH_S - this.wait) / FADE_S;
    this.wait = REFRESH_S;
    this.level = Math.min(1, Math.max(0, this.level + (burning ? step : -step)));
    const reach2 = this.limits.reachM ** 2;
    const shown = this.shownOf;
    shown.fill(0);
    let pools = 0;
    for (let i = 0; i < this.spots.length && pools < this.limits.cap; i++) {
      const s = this.spots[i];
      const want = isDark(s.door) ? 0 : 1;
      this.glow[i] += (want - this.glow[i]) * 0.12;
      const dx = s.x - eye.x;
      const dz = s.z - eye.z;
      if (dx * dx + dz * dz > reach2) continue;
      const flicker = 0.86 + 0.09 * Math.sin(time * 7.3 + i * 2.1) + 0.05 * Math.sin(time * 17.9 + i * 5.3);
      _light.setScalar(this.glow[i] * this.level * flicker);
      const n = shown[s.kind]++;
      this.body[s.kind].setMatrixAt(n, this.stand[i]);
      this.light[s.kind].setMatrixAt(n, this.stand[i]);
      this.light[s.kind].setColorAt(n, _light);
      this.pool.setMatrixAt(pools, this.lie[i]);
      this.pool.setColorAt(pools++, _light);
    }
    for (let k = 0; k < shown.length; k++) {
      Lanterns.publish(this.body[k], shown[k]);
      Lanterns.publish(this.light[k], shown[k]);
    }
    Lanterns.publish(this.pool, pools);
  }

  private static publish(m: THREE.InstancedMesh, count: number): void {
    m.count = count;
    m.visible = count > 0;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const m of [...this.body, ...this.light, this.pool]) {
      m.geometry.dispose();
      m.dispose();
    }
    (this.pool.material as THREE.MeshBasicMaterial).map?.dispose();
    for (const m of [this.body[0], this.light[0], this.pool]) (m.material as THREE.Material).dispose();
  }
}
