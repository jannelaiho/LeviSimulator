// The tours' moving parts for the intro, built from the tours' own models (places/levi/content/tours/models.ts) and drawn
import * as THREE from "three";
import { BeastBatch } from "../../../../game/src/npc/beast/batch";
import { BONE } from "../../../../game/src/npc/beast/data";
import { newDogPose, solveDog } from "../../../../game/src/npc/beast/dogSolve";
import { huskyCoat, huskyPose, huskySize, huskyStride, huskyWears, newDogMood, tugClip } from "../../../../game/src/npc/beast/husky";
import { bendInto } from "../../../../game/src/npc/beast/bend";
import * as MD from "../tours/models";
import { dogBend, pathAt, type PathPt, type TPath } from "../tours/path";

const M = new THREE.Matrix4(),
  M2 = new THREE.Matrix4();
const Q = new THREE.Quaternion(),
  E = new THREE.Euler(),
  SC = new THREE.Vector3(),
  TR = new THREE.Vector3();
const P: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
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
  ) {
    this.mesh = new THREE.InstancedMesh(geo, m, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.count = 0;
  }
  push(m: THREE.Matrix4): void {
    if (this.n >= this.cap) return;
    this.mesh.setMatrixAt(this.n, m);
    this.n++;
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.n = 0;
  }
}

const PAIR_S = [1.55, 3.15, 4.75];
const PAIR_X = 0.3;
const TUG_BACK = 1.1;
const DOG_POSE = newDogPose();
const DOG_MOOD = newDogMood();
/** The film may be wound to any moment, so the stride has to follow from the distance alone. */
const FILM_SPEED = 6.6;

export type Ground = (x: number, z: number) => number;

export class DogTeam {
  readonly group = new THREE.Group();
  readonly sled: THREE.Mesh;
  private readonly dogs = new BeastBatch("husky", 6, "intro-dogs", solveDog);
  private readonly tug = new THREE.Vector3();
  private lines: Inst;
  private mats: THREE.Material[] = [];
  constructor(parent: THREE.Object3D) {
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true });
    const lineMat = new THREE.MeshLambertMaterial({ color: 0x2a2622 });
    this.mats.push(lit, lineMat);
    for (const m of this.dogs.group.children) m.castShadow = true;
    this.lines = new Inst(new THREE.BoxGeometry(1, 1, 1), lineMat, 12);
    this.sled = new THREE.Mesh(MD.dogSledGeo(), lit);
    this.sled.castShadow = true;
    this.group.add(this.dogs.group, this.lines.mesh, this.sled);
    this.group.visible = false;
    parent.add(this.group);
  }
  place(gy: Ground, path: TPath, s: number, x: number, z: number, yaw: number, roll: number, v: number, dist: number): void {
    this.group.visible = true;
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const y = gy(x, z);
    const pitch = Math.atan2(gy(x + fx * 1.1, z + fz * 1.1) - gy(x - fx * 1.1, z - fz * 1.1), 2.2);
    this.sled.position.set(x, y + 0.02 + Math.abs(Math.sin(roll)) * 0.25, z);
    this.sled.rotation.set(pitch, yaw, -roll, "YXZ");
    this.dogs.begin();
    let lx = x + fx * 1.3,
      lz = z + fz * 1.3,
      ly = y + 0.3;
    for (let k = 0; k < 3; k++) {
      const at = s + 1.3 + PAIR_S[k];
      pathAt(path, at, P);
      const bend = dogBend(path, at, v);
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
        this.dog(dx, gy(dx, dz), dz, dyaw, slope, v, dist, i, bend);
        this.line(P.x - P.tx * TUG_BACK, py + 0.36, P.z - P.tz * TUG_BACK, this.tug.x, this.tug.y, this.tug.z, 0.008);
      }
    }
    this.dogs.end();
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
  private dog(x: number, y: number, z: number, yaw: number, slope: number, v: number, dist: number, i: number, bend: number): void {
    const m = DOG_MOOD;
    m.v = Math.max(0.2, v);
    m.strides = dist / huskyStride(FILM_SPEED);
    m.time = dist / FILM_SPEED;
    m.seed = i * 1.37;
    mat(x, y, z, yaw, slope, 0, huskySize(i), undefined, undefined, M2);
    this.dogs.add(M2, bendInto(huskyPose(DOG_POSE, m), bend), huskyCoat(i), huskyWears(i, true, true), BeastBatch.level(0), BONE.hips, tugClip(this.tug));
  }
  hide(): void {
    this.group.visible = false;
  }
  dispose(): void {
    this.dogs.dispose();
    this.lines.mesh.geometry.dispose();
    this.sled.geometry.dispose();
    for (const m of this.mats) m.dispose();
  }
}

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
