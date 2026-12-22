import * as THREE from "three";
import { defineFeature } from "../../features/context";
import { rng } from "../../world/util";
import { PAINTED } from "./on";

const REACH = 46;
const CELL = 1.7;
const MAX = 900;
const MOVE = 7;

/** Last summer's hay and a few willow shoots, standing up through the snow. */
function clump(): THREE.BufferGeometry {
  const r = rng(77);
  const pos: number[] = [],
    col: number[] = [],
    nor: number[] = [];
  const straw = ["#a8894f", "#c2a469", "#8b7143", "#7a5140"].map((c) => new THREE.Color(c));
  const tri = (p: number[][], c: THREE.Color) => {
    for (const v of p) {
      pos.push(...v);
      col.push(c.r, c.g, c.b);
      nor.push(0, 1, 0);
    }
  };
  for (let i = 0; i < 15; i++) {
    const a = r() * 6.28,
      out = r() * 0.16,
      h = 0.16 + r() * 0.3,
      lean = 0.1 + r() * 0.28;
    const x = Math.cos(a) * out,
      z = Math.sin(a) * out;
    const tx = x + Math.cos(a + r()) * lean + 0.1,
      tz = z + Math.sin(a + r()) * lean;
    const px = Math.sin(a) * 0.008,
      pz = -Math.cos(a) * 0.008;
    const mx = x * 0.6 + tx * 0.4,
      mz = z * 0.6 + tz * 0.4;
    const c = straw[Math.floor(r() * 4)];
    tri(
      [
        [x - px, -0.05, z - pz],
        [x + px, -0.05, z + pz],
        [mx, h * 0.7, mz],
      ],
      c,
    );
    tri(
      [
        [mx - px * 0.8, h * 0.6, mz - pz * 0.8],
        [mx + px * 0.8, h * 0.6, mz + pz * 0.8],
        [tx, h, tz],
      ],
      c,
    );
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

const hash = (x: number, z: number, k: number) => {
  const v = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453;
  return v - Math.floor(v);
};

export default defineFeature("paintedDryGrass", {
  mount(ctx) {
    if (!PAINTED) return;
    const time = { value: 0 };
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uGust = time;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uGust;").replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vec2 at = instanceMatrix[3].xz;
float gust = 0.55 + 0.45 * sin(uGust * 0.6 + dot(at, vec2(0.09, 0.05)));
transformed.xz += vec2(0.8, 0.6) * position.y * position.y * gust * (0.28 + 0.16 * sin(uGust * 3.1 + dot(at, vec2(1.7, 2.3))));`,
      );
    };
    const mesh = new THREE.InstancedMesh(clump(), mat, MAX);
    mesh.name = "painted-dry-grass";
    mesh.frustumCulled = false;
    mesh.userData.noShadow = true;
    mesh.count = 0;
    ctx.scene.add(mesh);
    ctx.onDispose(() => {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mat.dispose();
    });
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      p = new THREE.Vector3(),
      s = new THREE.Vector3();
    let fromX = Infinity,
      fromZ = Infinity;
    const plant = (cx: number, cz: number) => {
      const w = ctx.world,
        near = w.placement;
      let n = 0;
      const i0 = Math.floor((cx - REACH) / CELL),
        k0 = Math.floor((cz - REACH) / CELL),
        side = Math.ceil((REACH * 2) / CELL);
      for (let i = i0; i < i0 + side; i++)
        for (let k = k0; k < k0 + side && n < MAX; k++) {
          const x = (i + hash(i, k, 1)) * CELL,
            z = (k + hash(i, k, 2)) * CELL;
          if ((x - cx) ** 2 + (z - cz) ** 2 > REACH * REACH) continue;
          const stand = 0.5 + 0.5 * Math.sin(x * 0.21 + 1.3 * Math.sin(z * 0.13)) * Math.cos(z * 0.17 + 0.9 * Math.sin(x * 0.11));
          const sheltered = !!near?.obstacleNear(x, z, 1.1);
          if (hash(i, k, 3) > (sheltered ? 0.2 : stand > 0.86 ? 0.5 : 0.006)) continue;
          if (near?.obstacleNear(x, z, 0.25) || near?.nearBuilding(x, z, 0.3) || w.isOnRoad(x, z) || w.pisteAt(x, z) || w.isOnPath?.(x, z)) continue;
          const size = 0.55 + hash(i, k, 4) * 0.6;
          m.compose(p.set(x, w.heightAt(x, z), z), q.setFromAxisAngle(up, hash(i, k, 5) * 6.28), s.set(size, size * (0.8 + 0.5 * hash(i, k, 6)), size));
          mesh.setMatrixAt(n++, m);
        }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    };
    ctx.onFrame("sky", () => {
      time.value = performance.now() / 1000;
      const { x, z } = ctx.state().player;
      if (Math.hypot(x - fromX, z - fromZ) < MOVE) return;
      fromX = x;
      fromZ = z;
      plant(x, z);
    });
  },
});
