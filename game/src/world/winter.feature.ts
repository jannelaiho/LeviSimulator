// The flat parapet on the west side of the square carries a row of timber brackets.
// Repeat the Blender module along surveyed edges, sharing geometry across all bays.
import * as THREE from "three";
import { defineFeature } from "../features/context";
import { VILLAGE_WINTER_ENABLED } from "../flags";
import { hiDetail } from "../render/quality";
import { place } from "./mesh";

export default defineFeature(
  "winterEaves",
  VILLAGE_WINTER_ENABLED && {
    mount(ctx) {
      if (!hiDetail()) return;
      const roof = ctx.world.roofs.get("b385245599");
      if (!roof) return;
      const bays: THREE.Matrix4[] = [];
      for (const [x, y, z, endX, , endZ] of roof.eaves) {
        const dx = endX - x;
        const dz = endZ - z;
        // The two long street fronts face east and north. Skip courtyard returns.
        if (dz >= 0 && dx >= 0) continue;
        const length = Math.hypot(dx, dz);
        if (length < 30) continue;
        const count = Math.round(length);
        for (let i = 0; i < count; i++) {
          const t = (i + 0.5) / count;
          bays.push(place(x + t * dx, y, z + t * dz, Math.atan2(-dz, dx), length / count, 1, 1));
        }
      }
      if (!bays.length) return;
      let disposed = false;
      const group = new THREE.Group();
      group.name = "winter-eaves";
      ctx.onDispose(() => {
        disposed = true;
        group.removeFromParent();
        for (const mesh of group.children) {
          if (mesh instanceof THREE.InstancedMesh) {
            mesh.dispose();
            mesh.geometry.dispose();
            mesh.material.dispose();
          }
        }
      });
      async function load() {
        const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
        if (disposed) return;
        const { scene } = await new GLTFLoader().loadAsync(new URL("./winterEaves.glb", import.meta.url).href);
        scene.updateMatrixWorld();
        scene.traverse((part) => {
          if (!(part instanceof THREE.Mesh)) return;
          if (disposed) {
            part.geometry.dispose();
            part.material.dispose();
            return;
          }
          part.geometry.applyMatrix4(part.matrixWorld);
          const row = new THREE.InstancedMesh(part.geometry, part.material, bays.length);
          for (let i = 0; i < bays.length; i++) row.setMatrixAt(i, bays[i]);
          row.receiveShadow = true;
          group.add(row);
        });
        if (!disposed) ctx.scene.add(group);
      }
      void load().catch((error) => console.warn("Could not load the square roof trim", error));
    },
  },
);
