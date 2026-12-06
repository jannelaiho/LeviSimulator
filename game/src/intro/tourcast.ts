// (intro2) The tours' moving parts for the intro, built from the tours' own models (src/tours/models.ts) and drawn
// the way src/tours/view.ts draws them (dog gait, gangline, sleigh + lantern, cargo sled), plus the bufo card foil
// pack as it floats in the world (src/cards/index.ts packMesh). Read-only use of those modules: nothing here
// touches the live tours or cards state.
import * as THREE from "three";
import * as MD from "../tours/models";
import { pathAt, type PathPt, type TPath } from "../tours/path";

const M = new THREE.Matrix4(),
  M2 = new THREE.Matrix4(),
  M3 = new THREE.Matrix4();
const Q = new THREE.Quaternion(),
  E = new THREE.Euler(),
  SC = new THREE.Vector3(),
  TR = new THREE.Vector3();
const COL = new THREE.Color();
const P: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
function mat(x: number, y: number, z: number, yaw: number, pitch = 0, roll = 0, sx = 1, sy = sx, sz = sx, out = M): THREE.Matrix4 {
  Q.setFromEuler(E.set(pitch, yaw, roll, "YXZ"));
  return out.compose(TR.set(x, y, z), Q, SC.set(sx, sy, sz));
}

class Inst {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  constructor(
    geo: THREE.BufferGeometry,
    m: THREE.Material,
    readonly cap: number,
    tint = false,
  ) {
    this.mesh = new THREE.InstancedMesh(geo, m, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (tint) this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.count = 0;
  }
  push(m: THREE.Matrix4, c?: THREE.Color): void {
    if (this.n >= this.cap) return;
    this.mesh.setMatrixAt(this.n, m);
    if (c && this.mesh.instanceColor) this.mesh.setColorAt(this.n, c);
    this.n++;
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.n = 0;
  }
}

/** dog pairs ahead of the sled's tow point, as in src/tours/view.ts */
const PAIR_S = [1.55, 3.15, 4.75];
const PAIR_X = 0.3;
const DOG_TINT = [
  [1, 1, 1],
  [0.82, 0.78, 0.72],
  [1.08, 1.02, 0.96],
  [0.7, 0.7, 0.74],
  [0.95, 0.86, 0.74],
  [0.86, 0.9, 0.96],
];

export type Ground = (x: number, z: number) => number;

/** A six-dog team and its basket sled. */
export class DogTeam {
  readonly group = new THREE.Group();
  readonly sled: THREE.Mesh;
  private dogs: Inst;
  private legs: Inst;
  private lines: Inst;
  private mats: THREE.Material[] = [];
  constructor(parent: THREE.Object3D) {
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true });
    const legMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xe4dfd6 });
    const lineMat = new THREE.MeshLambertMaterial({ color: 0x2a2622 });
    this.mats.push(lit, legMat, lineMat);
    this.dogs = new Inst(MD.huskyGeo(), lit, 6, true);
    this.legs = new Inst(MD.legGeo(), legMat, 24);
    this.lines = new Inst(new THREE.BoxGeometry(1, 1, 1), lineMat, 12);
    this.sled = new THREE.Mesh(MD.dogSledGeo(), lit);
    this.sled.castShadow = true;
    this.group.add(this.dogs.mesh, this.legs.mesh, this.lines.mesh, this.sled);
    this.group.visible = false;
    parent.add(this.group);
  }
  /**
   * Sled at (x, z, yaw) with `roll` (tipping, + = onto its right side); the dogs run along `path` from distance
   * `s` (the sled's own station) at speed v, `dist` = metres run (gait), t = time.
   */
  place(gy: Ground, path: TPath, s: number, x: number, z: number, yaw: number, roll: number, v: number, dist: number): void {
    this.group.visible = true;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const y = gy(x, z);
    const pitch = Math.atan2(gy(x + fx * 1.1, z + fz * 1.1) - gy(x - fx * 1.1, z - fz * 1.1), 2.2);
    this.sled.position.set(x, y + 0.02 + Math.abs(Math.sin(roll)) * 0.25, z);
    this.sled.rotation.set(pitch, yaw, -roll, "YXZ");
    let lx = x + fx * 1.3,
      lz = z + fz * 1.3,
      ly = y + 0.3;
    for (let k = 0; k < 3; k++) {
      pathAt(path, s + 1.3 + PAIR_S[k], P);
      const py = gy(P.x, P.z);
      const dyaw = Math.atan2(-P.tx, -P.tz);
      const slope = Math.atan2(gy(P.x + P.tx * 0.4, P.z + P.tz * 0.4) - gy(P.x - P.tx * 0.4, P.z - P.tz * 0.4), 0.8);
      this.line(lx, ly, lz, P.x, py + 0.36, P.z);
      lx = P.x;
      lz = P.z;
      ly = py + 0.36;
      for (const side of [-1, 1]) {
        const i = k * 2 + (side > 0 ? 1 : 0);
        const dx = P.x - P.tz * PAIR_X * side,
          dz = P.z + P.tx * PAIR_X * side;
        this.dog(dx, gy(dx, dz), dz, dyaw, slope, v, dist, i);
        this.line(P.x - P.tx * 0.55, py + 0.36, P.z - P.tz * 0.55, dx + P.tx * 0.2, py + 0.6, dz + P.tz * 0.2, 0.008);
      }
    }
    this.dogs.end();
    this.legs.end();
    this.lines.end();
  }
  private line(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r = 0.011): void {
    const dx = bx - ax,
      dy = by - ay,
      dz = bz - az;
    const L = Math.hypot(dx, dy, dz);
    if (L < 0.02) return;
    this.lines.push(mat((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)), 0, r * 2, r * 2, L));
  }
  /** a running dog (src/tours/view.ts drawDog, mood 2: trot blending into a gallop with speed) */
  private dog(x: number, y: number, z: number, yaw: number, slope: number, v0: number, dist: number, i: number): void {
    const L = MD.DOG_LEG;
    const seed = i * 1.37;
    const v = Math.max(0.2, v0);
    const gallop = clamp((v - 3.8) / 1.6, 0, 1);
    const stride = 0.85 + 0.75 * gallop;
    const ph = (dist / stride) * Math.PI * 2 + seed * 2.3;
    const amp = clamp(v / 2.5, 0.2, 1) * (0.45 + 0.4 * gallop);
    const dy = Math.abs(Math.sin(ph)) * 0.035 * gallop;
    const pitch = slope + Math.sin(ph + 0.6) * 0.07 * gallop;
    mat(x, y + dy, z, yaw, pitch, 0, 1, 1, 1, M2);
    const tint = DOG_TINT[i % DOG_TINT.length];
    this.dogs.push(M2, COL.setRGB(tint[0], tint[1], tint[2]));
    for (let k = 0; k < 4; k++) {
      const front = k < 2,
        side = k % 2 ? 1 : -1;
      const trot = ph + (front === side > 0 ? 0 : Math.PI);
      const gal = ph + (front ? 0 : Math.PI * 0.85) + side * 0.3;
      const ang = Math.sin(trot * (1 - gallop) + gal * gallop) * amp;
      M3.makeRotationX(ang).setPosition(side * L.x, L.y, front ? L.zf : L.zh);
      M.multiplyMatrices(M2, M3);
      M.scale(SC.set(L.r, L.len, L.r));
      this.legs.push(M);
    }
  }
  hide(): void {
    this.group.visible = false;
  }
  dispose(): void {
    for (const o of [this.dogs, this.legs, this.lines]) o.mesh.geometry.dispose();
    this.sled.geometry.dispose();
    for (const m of this.mats) m.dispose();
  }
}

/** The farm's reindeer sleigh with its lantern (the reindeer itself is an intro Deer). */
export class Sleigh {
  readonly group = new THREE.Group();
  private mats: THREE.Material[] = [];
  constructor(parent: THREE.Object3D) {
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true });
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc27a).multiplyScalar(2.2) });
    this.mats.push(lit, glow);
    const body = new THREE.Mesh(MD.sleighGeo(), lit);
    body.castShadow = true;
    const lan = new THREE.Mesh(MD.lanternGeo(), lit),
      glass = new THREE.Mesh(MD.lanternGlassGeo(), glow);
    lan.position.set(MD.SLEIGH.lampX - 0.08, MD.SLEIGH.lampY - 0.27, MD.SLEIGH.lampZ);
    glass.position.copy(lan.position);
    this.group.add(body, lan, glass);
    this.group.visible = false;
    parent.add(this.group);
  }
  place(gy: Ground, x: number, z: number, yaw: number): void {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    this.group.visible = true;
    this.group.position.set(x, gy(x, z) + 0.01, z);
    this.group.rotation.set(Math.atan2(gy(x + fx, z + fz) - gy(x - fx, z - fz), 2), yaw, 0, "YXZ");
  }
  hide(): void {
    this.group.visible = false;
  }
  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.mats) m.dispose();
  }
}

/** The aurora guide's cargo sled (reki). */
export class Reki {
  readonly mesh: THREE.Mesh;
  private m: THREE.Material;
  constructor(parent: THREE.Object3D) {
    this.m = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.mesh = new THREE.Mesh(MD.cargoSledGeo(), this.m);
    this.mesh.castShadow = true;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }
  place(gy: Ground, x: number, z: number, yaw: number): void {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    this.mesh.visible = true;
    this.mesh.position.set(x, gy(x, z) + 0.01, z);
    this.mesh.rotation.set(Math.atan2(gy(x + fx, z + fz) - gy(x - fx, z - fz), 2), yaw, 0, "YXZ");
  }
  hide(): void {
    this.mesh.visible = false;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.m.dispose();
  }
}

/** A bufo card foil pack as it floats above the snow in the game (same artwork as src/cards/index.ts packMesh). */
export class Pack {
  readonly mesh: THREE.Mesh;
  private tex: THREE.CanvasTexture;
  constructor(parent: THREE.Object3D) {
    const cv = document.createElement("canvas");
    cv.width = 64;
    cv.height = 96;
    const g = cv.getContext("2d")!;
    const grd = g.createLinearGradient(0, 0, 64, 96);
    grd.addColorStop(0, "#2f7d3b");
    grd.addColorStop(0.5, "#5cbf5a");
    grd.addColorStop(1, "#1d5a2b");
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 96);
    g.fillStyle = "#e9c46a";
    g.fillRect(0, 0, 64, 9);
    g.fillRect(0, 87, 64, 9);
    g.fillStyle = "#c6e8a8";
    g.beginPath();
    g.ellipse(32, 52, 20, 16, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#16301b";
    g.beginPath();
    g.arc(24, 46, 4, 0, Math.PI * 2);
    g.arc(40, 46, 4, 0, Math.PI * 2);
    g.fill();
    g.font = "bold 13px sans-serif";
    g.textAlign = "center";
    g.fillText("BUFO", 32, 80);
    this.tex = new THREE.CanvasTexture(cv);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshStandardMaterial({ map: this.tex, emissive: new THREE.Color("#3a8a40"), emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.3 });
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.06), m);
    this.mesh.castShadow = true;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }
  hide(): void {
    this.mesh.visible = false;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.tex.dispose();
  }
}
