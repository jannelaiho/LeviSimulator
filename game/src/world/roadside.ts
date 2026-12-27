// Roadside details that make rural Lapland roads read as lived-in: plough marker poles
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";
import type { WorldQueries } from "./queries";
import { C, Chunked, deferredMeshes, Proto, cyl, deform, place, sphere } from "./mesh";
import { rng, walkPolyline } from "./util";
import { addThinPole } from "./thinSolids";
import { ParkingGroup } from "../render/parking";

const CHUNK = 450;
const RANGE = 900;
/** The skirt of a spruce may hang over the edge of a boulder. */
const TREE_ROOM = 0.6;
const POLE_TOP_M = 2.1;

function poleProto(): Proto {
  return new Proto([
    { geo: cyl(0.018, 0.024, 2.4, 5, 0, 0.9, 0), color: C("#b8441e") },
    { geo: cyl(0.021, 0.021, 0.22, 5, 0, 1.85, 0), color: C("#f2f2ee") },
    { geo: cyl(0.02, 0.02, 0.08, 5, 0, 2.02, 0), color: C("#c81e14") },
  ]);
}

function boulderProto(seed: number): Proto {
  const r = rng(seed);
  const k = [r() * 6, r() * 6, r() * 6];
  const rock = deform(sphere(1, 6, 4), (v) => {
    v.multiplyScalar(1 + 0.18 * Math.sin(v.x * 3 + k[0]) * Math.sin(v.z * 2.6 + k[1]) + 0.1 * Math.sin(v.y * 4 + k[2]));
    v.y = v.y * 0.6 - 0.25;
  });
  const cap = deform(sphere(1, 7, 3), (v) => v.set(v.x * 0.85, Math.max(v.y, 0) * 0.35 + 0.08, v.z * 0.85));
  return new Proto([
    { geo: rock, color: C("#4b4845") },
    { geo: cap, color: C("#eef3fa") },
  ]);
}

export class Roadside {
  readonly group = new ParkingGroup();
  readonly counts: Record<string, number> = { plowPoles: 0, roadsideBoulders: 0 };
  readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });
  private chunks: { mesh: THREE.Mesh; cx: number; cz: number }[] = [];

  private readonly boulders: number[] = [];
  /** The boulders are only drawn: nothing else knows where they lie. */
  boulderNear(x: number, z: number, r: number): boolean {
    const b = this.boulders;
    for (let i = 0; i < b.length; i += 3) if (Math.hypot(b[i] - x, b[i + 1] - z) < b[i + 2] + r) return true;
    return false;
  }

  constructor(hf: Heightfield, f: WorldFeatures, q: WorldQueries, nearTree: (x: number, z: number, r: number) => boolean, nearLog: typeof nearTree) {
    this.group.name = "roadside";
    const set = new Chunked(CHUNK, hf.half, false, false, true);
    const pole = poleProto();
    const rocks = [boulderProto(3), boulderProto(7), boulderProto(11)];
    const m = new THREE.Matrix4();
    const r = rng(616);
    const { boulders } = this;
    for (const road of f.roads) {
      if (road.kind !== "main" && road.kind !== "street" && road.kind !== "service") continue;
      const Wd = road.kind === "main" ? 1.1 : road.kind === "street" ? 0.95 : 0.7;
      const off = road.width / 2 + 0.15 + 2.0 * Wd + 0.5;
      const spacing = road.kind === "main" ? 50 : 60;
      for (const side of [-1, 1]) {
        walkPolyline(road.points, spacing, side > 0 ? spacing / 2 : 3, (x, z, dx, dz) => {
          const nx = -dz * side,
            nz = dx * side;
          const px = x + nx * off,
            pz = z + nz * off;
          if (q.nearBuilding(px, pz, 22) || q.isOnRoad(px, pz) || q.pisteAt(px, pz) || q.obstacleNear(px, pz, 0.6)) return;
          const y = hf.heightAt(px, pz);
          m.compose(
            new THREE.Vector3(px, y, pz),
            new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.06, r() * 6.28, (r() - 0.5) * 0.06)),
            new THREE.Vector3(1, 0.9 + r() * 0.2, 1),
          );
          set.at(px, pz).add(pole, m);
          addThinPole(px, pz, 0.03, undefined, false, y + POLE_TOP_M);
          this.counts.plowPoles++;
        });
        walkPolyline(road.points, 37, 11 + side * 5, (x, z, dx, dz) => {
          if (r() > 0.22) return;
          const nx = -dz * side,
            nz = dx * side;
          const d = off + 1.2 + r() * 3;
          const px = x + nx * d,
            pz = z + nz * d;
          if (q.nearBuilding(px, pz, 6) || q.isOnRoad(px, pz) || q.pisteAt(px, pz) || q.obstacleNear(px, pz, 1.2)) return;
          const s = 0.35 + r() * 0.55;
          const rock = rocks[Math.floor(r() * 3)],
            yaw = r() * 6.28,
            wide = s * (1 + r() * 0.4);
          if (nearTree(px, pz, wide * TREE_ROOM) || nearLog(px, pz, wide)) return;
          for (let i = 0; i < boulders.length; i += 3) if (Math.hypot(boulders[i] - px, boulders[i + 1] - pz) < boulders[i + 2] + wide) return;
          boulders.push(px, pz, wide);
          set.at(px, pz).add(rock, place(px, hf.heightAt(px, pz), pz, yaw, wide, s, s));
          this.counts.roadsideBoulders++;
        });
      }
    }
    for (const [k, b] of set.map) {
      if (b.empty) continue;
      const mesh = deferredMeshes.mesh(set, k, this.material, RANGE);
      const [cx, cz] = set.centre(k);
      mesh.name = "roadside";
      mesh.matrixAutoUpdate = false;
      this.chunks.push({ mesh, cx, cz });
      this.group.add(mesh);
    }
  }

  setNight(n: number): void {
    this.material.color.setScalar(1 + 0.8 * n);
  }

  update(camera: THREE.Camera): void {
    const p = camera.position;
    for (const c of this.chunks) deferredMeshes.show(c.mesh, Math.hypot(c.cx - p.x, c.cz - p.z) < RANGE);
  }
}
