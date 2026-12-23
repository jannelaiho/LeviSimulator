import * as THREE from "three";
import { protoGeo } from "../events/props";
import { BeastBatch } from "../npc/beast/batch";
import { RED_NOSED_COATS } from "../npc/beast/coats";
import { BONE, beastData } from "../npc/beast/data";
import { deerPose } from "../npc/beast/deer";
import { newBeastPose } from "../npc/beast/pose";
import { strideHz } from "../npc/deerGait";
import { box, C, cyl, sphere } from "../world/mesh";

const SIZE = 1.12;
const LINKS = 12;
const LINK = 0.34;
const REIN_R = 0.022;
/** One antler: in December the bulls are shedding theirs. */
const WEARS = 0b0001;
const COAT = RED_NOSED_COATS[2];

function tether(): THREE.BufferGeometry {
  const wood = C("#6b4a30"),
    tin = C("#8d979c"),
    lichen = C("#c9cfae");
  return protoGeo([
    { geo: cyl(0.06, 0.075, 1.5, 7).translate(0, 0.65, 0), color: wood },
    { geo: box(0.2, 0.05, 0.2).translate(0, 1.42, 0), color: C("#f4f8ff") },
    { geo: cyl(0.19, 0.15, 0.32, 10).translate(1.5, 0.16, -1.15), color: tin },
    { geo: sphere(0.17, 8, 5, 1.5, 0.31, -1.15), color: lichen },
  ]);
}

export class BoltView {
  readonly group = new THREE.Group();
  private readonly deer = new BeastBatch("reindeer", 1, "bolt-deer");
  private readonly rein: THREE.InstancedMesh;
  private readonly post: THREE.Mesh;
  private readonly pose = newBeastPose();
  private readonly mood = { phase: 0, v: 0, time: 0, seed: 7, graze: 0 };
  private readonly links = Array.from({ length: LINKS + 1 }, () => new THREE.Vector3());
  private laid = false;
  private readonly muzzle = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly k = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(private readonly heightAt: (x: number, z: number) => number) {
    this.group.name = "reindeer-bolt";
    const cloth = new THREE.MeshLambertMaterial();
    this.rein = new THREE.InstancedMesh(new THREE.CylinderGeometry(REIN_R, REIN_R, 1, 5, 1, true), cloth, LINKS);
    const red = new THREE.Color("#c3202b"),
      yellow = new THREE.Color("#e6b93a");
    for (let i = 0; i < LINKS; i++) this.rein.setColorAt(i, i % 3 === 2 ? yellow : red);
    this.rein.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rein.frustumCulled = false;
    this.post = new THREE.Mesh(tether(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    this.post.castShadow = true;
    this.group.add(this.deer.group, this.rein, this.post);
    this.group.visible = false;
  }

  /** `hand` is where the handler holds the rein, or null while it trails on the snow. */
  show(x: number, z: number, yaw: number, v: number, graze: number, dt: number, cam: THREE.Vector3, hand: THREE.Vector3 | null): void {
    const y = this.heightAt(x, z);
    const md = this.mood;
    md.v = v / SIZE;
    md.time += dt;
    md.phase = (md.phase + strideHz(md.v) * dt) % 1;
    md.graze += (graze - md.graze) * Math.min(1, dt * 2);
    this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e.set(0, yaw, 0)), this.k.setScalar(SIZE));
    this.muzzle.copy(beastData("reindeer").pivots[BONE.jaw]);
    this.deer.begin();
    this.deer.add(this.m, deerPose(this.pose, md), COAT, WEARS, BeastBatch.level(this.p.distanceTo(cam)), BONE.head, this.muzzle);
    this.deer.end();
    if (hand) this.hang(hand);
    else this.trail();
    this.drawRein();
    this.group.visible = true;
  }

  placePost(x: number, z: number, yaw: number): void {
    this.post.position.set(x, this.heightAt(x, z), z);
    this.post.rotation.y = yaw;
  }

  hide(): void {
    this.group.visible = false;
    this.laid = false;
  }

  private hang(hand: THREE.Vector3): void {
    const sag = Math.max(0, LINKS * LINK - this.muzzle.distanceTo(hand)) * 0.4;
    for (let i = 0; i <= LINKS; i++) {
      const t = i / LINKS;
      const q = this.links[i].lerpVectors(this.muzzle, hand, t);
      q.y = Math.max(this.heightAt(q.x, q.z) + REIN_R, q.y - sag * 4 * t * (1 - t));
    }
    this.laid = true;
  }

  private trail(): void {
    const a = this.links;
    a[0].copy(this.muzzle);
    for (let i = 1; i <= LINKS; i++) {
      const q = a[i];
      const before = a[i - 1];
      if (!this.laid) q.set(before.x + LINK, before.y, before.z);
      const dx = q.x - before.x,
        dz = q.z - before.z;
      const floor = this.heightAt(q.x, q.z) + REIN_R;
      q.y = Math.max(floor, before.y - LINK * 0.85);
      const flat = Math.sqrt(Math.max(0.01, LINK * LINK - (before.y - q.y) ** 2));
      const d = Math.hypot(dx, dz) || 1;
      if (d > flat) {
        q.x = before.x + (dx / d) * flat;
        q.z = before.z + (dz / d) * flat;
      }
    }
    this.laid = true;
  }

  private drawRein(): void {
    for (let i = 0; i < LINKS; i++) {
      const a = this.links[i],
        b = this.links[i + 1];
      this.k.subVectors(b, a);
      const len = this.k.length() || 1e-3;
      this.q.setFromUnitVectors(this.up, this.k.divideScalar(len));
      this.p.addVectors(a, b).multiplyScalar(0.5);
      this.rein.setMatrixAt(i, this.m.compose(this.p, this.q, this.k.set(1, len * 1.04, 1)));
    }
    this.rein.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.deer.dispose();
    this.rein.geometry.dispose();
    (this.rein.material as THREE.Material).dispose();
    this.rein.dispose();
    this.post.geometry.dispose();
    (this.post.material as THREE.Material).dispose();
  }
}
