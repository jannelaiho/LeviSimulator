import * as THREE from "three";
import { artModel } from "../art/hooks";
import { defineFeature } from "../features/context";
import { weather } from "../render/weather";
import { season } from "../season";
import { lakeAt } from "../sim/iceField";

const REACH = 46;
const CELL = 1.7;
const MAX = 700;
const MOVE = 7;
/** The square is trodden flat. */
const SQUARE = 26;

const hash = (x: number, z: number, k: number) => {
  const v = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

export default defineFeature("groundPlants", {
  mount(ctx) {
    const plant = artModel("groundPlant")?.();
    if (!plant) return;
    const { geometry, material, wind } = plant;
    const mesh = new THREE.InstancedMesh(geometry, material, MAX);
    mesh.name = "ground-plants";
    mesh.frustumCulled = false;
    mesh.userData.noShadow = true;
    mesh.count = 0;
    ctx.scene.add(mesh);
    ctx.onDispose(() => {
      mesh.removeFromParent();
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    });
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      p = new THREE.Vector3(),
      s = new THREE.Vector3();
    const w = ctx.world,
      place = w.placement;
    const [squareX, squareZ] = w.stats.square;
    const free = (x: number, z: number) =>
      Math.hypot(x - squareX, z - squareZ) > SQUARE &&
      !place?.obstacleNear(x, z, 0.25) &&
      !place?.nearBuilding(x, z, 0.3) &&
      !w.isOnRoad(x, z) &&
      !((w.roadDeckAt?.(x, z) ?? 0) > 0.01) &&
      !w.isOnPath?.(x, z) &&
      !w.pisteAt(x, z) &&
      !lakeAt(w.features, x, z);
    let fromX = Infinity,
      fromZ = Infinity;
    const sow = (cx: number, cz: number) => {
      let n = 0;
      const i0 = Math.floor((cx - REACH) / CELL),
        k0 = Math.floor((cz - REACH) / CELL),
        side = Math.ceil((REACH * 2) / CELL);
      for (let i = i0; i <= i0 + side; i++)
        for (let k = k0; k <= k0 + side && n < MAX; k++) {
          const x = (i + hash(i, k, 1)) * CELL,
            z = (k + hash(i, k, 2)) * CELL;
          if ((x - cx) ** 2 + (z - cz) ** 2 > REACH * REACH) continue;
          const roll = hash(i, k, 3);
          if (roll > 0.5) continue;
          const stand = 0.5 + 0.5 * Math.sin(x * 0.21 + 1.3 * Math.sin(z * 0.13)) * Math.cos(z * 0.17 + 0.9 * Math.sin(x * 0.11));
          if (roll > (stand > 0.86 ? 0.5 : 0.006) && !(roll < 0.2 && place?.obstacleNear(x, z, 1.1))) continue;
          if (!free(x, z)) continue;
          const size = 0.55 + hash(i, k, 4) * 0.6;
          m.compose(p.set(x, w.heightAt(x, z), z), q.setFromAxisAngle(up, hash(i, k, 5) * 6.28), s.set(size, size * (0.8 + 0.5 * hash(i, k, 6)), size));
          mesh.setMatrixAt(n++, m);
        }
      mesh.count = season().snowCover > 0.5 ? n : 0;
      mesh.instanceMatrix.needsUpdate = true;
    };
    ctx.onFrame("sky", (f) => {
      wind.value.set(weather.windX, weather.windZ, wind.value.z + (f.paused ? 0 : f.dt));
      const { x, z } = ctx.camera.position;
      if (Math.hypot(x - fromX, z - fromZ) < MOVE) return;
      fromX = x;
      fromZ = z;
      sow(x, z);
    });
  },
});
