/**
 * Draws the runaway husky team: six sled dogs (the tours' model) galloping up the village main road with the empty
 * sled bouncing along behind. Two instanced meshes for the dogs and their legs plus one for the sled, hidden unless
 * the team is within sight. Reads the pure positions in sim.ts, owns no state of its own beyond the pose it is told.
 */
import * as THREE from "three";
import type { Path } from "../events/path";
import { DOG_LEG, dogSledGeo, huskyGeo, legGeo } from "../tours/models";
import { dogAtDist, TEAM_SIZE } from "./sim";

const TINT = [
  [1, 1, 1],
  [0.82, 0.78, 0.72],
  [1.08, 1.02, 0.96],
  [0.7, 0.7, 0.74],
  [0.95, 0.86, 0.74],
  [0.86, 0.9, 0.96],
];
/** drawn only when the camera is this near the team */
const SEE = 450;

export class HuskyRunView {
  readonly group = new THREE.Group();
  private readonly dogs: THREE.InstancedMesh;
  private readonly legs: THREE.InstancedMesh;
  private readonly sled: THREE.Mesh;
  private readonly o = new THREE.Object3D();
  private readonly leg = new THREE.Object3D();
  private readonly body = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly col = new THREE.Color();
  private readonly at = [0, 0, 0, 0];
  private readonly tail = [0, 0, 0, 0];
  private readonly mats: THREE.Material[];
  /** where the leader is, for the prompt and the beacon (x, z) */
  readonly lead = { x: 0, z: 0, near: Infinity };

  constructor(private heightAt: (x: number, z: number) => number) {
    this.group.name = "husky-run";
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.dogs = new THREE.InstancedMesh(huskyGeo(), lit, TEAM_SIZE);
    this.dogs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(TEAM_SIZE * 3).fill(1), 3);
    this.legs = new THREE.InstancedMesh(legGeo(), new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xe4dfd6 }), TEAM_SIZE * 4);
    this.sled = new THREE.Mesh(dogSledGeo(), lit);
    for (const m of [this.dogs, this.legs]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
    }
    this.sled.frustumCulled = false;
    this.o.rotation.order = "YXZ";
    this.group.add(this.dogs, this.legs, this.sled);
    this.mats = [this.dogs.material, this.legs.material, this.sled.material] as THREE.Material[];
    this.group.visible = false;
  }

  /**
   * Pose the team with its leader `dist` metres along its run, going `speed` m/s. `sit` > 0 freezes it where it was
   * calmed: the dogs sit and pant instead of running. `fade` (0..1) is how opaque the whole team is.
   */
  show(road: Path, stop: number, dist: number, speed: number, sit: number, camX: number, camZ: number, fade = 1): void {
    const a = this.at;
    dogAtDist(road, stop, dist, 0, a);
    this.fade(fade);
    this.lead.x = a[0];
    this.lead.z = a[1];
    this.lead.near = Math.hypot(a[0] - camX, a[1] - camZ);
    this.group.visible = this.lead.near < SEE;
    if (!this.group.visible) return;
    const gallop = Math.min(1, Math.max(0, (speed - 3.8) / 1.6));
    const amp = sit > 0 ? 0 : Math.min(1, speed / 2.5) * (0.45 + 0.4 * gallop);
    for (let i = 0; i < TEAM_SIZE; i++) {
      dogAtDist(road, stop, dist, i, a);
      const yaw = Math.atan2(-a[2], -a[3]);
      const seed = i * 1.37;
      const ph = (dist / (0.85 + 0.75 * gallop)) * Math.PI * 2 + seed * 2.3;
      const y = this.heightAt(a[0], a[1]);
      const bounce = sit > 0 ? 0 : Math.abs(Math.sin(ph)) * 0.035 * gallop;
      this.o.position.set(a[0], y + bounce - sit * 0.02, a[1]);
      this.o.rotation.set(sit * 0.5 + (sit > 0 ? 0 : Math.sin(ph + 0.6) * 0.07 * gallop), yaw + (sit > 0 ? Math.sin(seed * 5) * 0.4 : 0), 0);
      this.o.updateMatrix();
      this.body.copy(this.o.matrix);
      this.dogs.setMatrixAt(i, this.body);
      const tint = TINT[i % TINT.length];
      this.dogs.setColorAt(i, this.col.setRGB(tint[0], tint[1], tint[2]));
      for (let k = 0; k < 4; k++) {
        const front = k < 2,
          side = k % 2 ? 1 : -1;
        let ang = 0;
        if (sit > 0) ang = front ? -0.5 : 1.25;
        else {
          const trot = ph + (front === side > 0 ? 0 : Math.PI);
          const gal = ph + (front ? 0 : Math.PI * 0.85) + side * 0.3;
          ang = Math.sin(trot * (1 - gallop) + gal * gallop) * amp;
        }
        this.leg.rotation.set(ang, 0, 0);
        this.leg.position.set(side * DOG_LEG.x, DOG_LEG.y, front ? DOG_LEG.zf : DOG_LEG.zh);
        this.leg.scale.set(DOG_LEG.r, DOG_LEG.len, DOG_LEG.r);
        this.leg.updateMatrix();
        this.m.multiplyMatrices(this.body, this.leg.matrix);
        this.legs.setMatrixAt(i * 4 + k, this.m);
      }
    }
    this.dogs.instanceMatrix.needsUpdate = true;
    this.legs.instanceMatrix.needsUpdate = true;
    if (this.dogs.instanceColor) this.dogs.instanceColor.needsUpdate = true;
    // the sled is dragged on its tow line behind the last row, swinging a little
    const b = this.tail;
    dogAtDist(road, stop, dist, TEAM_SIZE, b);
    dogAtDist(road, stop, dist, TEAM_SIZE + 1, a);
    const sx = (a[0] + b[0]) / 2,
      sz = (a[1] + b[1]) / 2;
    this.sled.position.set(sx, this.heightAt(sx, sz), sz);
    this.sled.rotation.y = Math.atan2(-(a[2] + b[2]), -(a[3] + b[3])) + Math.sin(dist * 0.35) * 0.18 * gallop;
    this.sled.visible = true;
  }

  private fade(f: number): void {
    const t = f < 1;
    for (const m of this.mats) {
      // the shader is built opaque (alpha forced to 1), so a change of mode needs a rebuild; opacity alone does not
      if (m.transparent !== t) {
        m.transparent = t;
        m.needsUpdate = true;
      }
      m.opacity = f;
    }
  }

  hide(): void {
    this.fade(1);
    this.group.visible = false;
    this.lead.near = Infinity;
  }

  dispose(): void {
    for (const m of [this.dogs, this.legs, this.sled]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}
