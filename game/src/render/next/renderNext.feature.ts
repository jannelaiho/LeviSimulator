import * as THREE from "three";
import { defineFeature } from "../../features/context";
import { RENDER_NEXT_ENABLED } from "../../flags";
import { SUN_DISC } from "../atmosphere";
import { setSunHaze } from "./sunHaze";
import { TerrainShade } from "./terrainShade";
import { hiddenGlsl } from "./webgpu";

declare module "../../features/context" {
  interface Handles {
    renderNext: { shade: TerrainShade | null; toLight: THREE.Vector3; hiddenGlsl: Set<string> };
  }
}

export default defineFeature(
  "renderNext",
  RENDER_NEXT_ENABLED && {
    mount(ctx) {
      // the node renderer runs none of the GLSL chunk patches, so only the WebGL renderer gets the shade
      const gl = !("isWebGPURenderer" in ctx.renderer);
      const hf = ctx.world.ground.hf;
      const shade = gl ? new TerrainShade(hf.h, hf.n, hf.size, ctx.renderer) : null;
      let light: THREE.DirectionalLight | null = null;
      ctx.scene.traverse((o) => {
        if (!light && (o as THREE.DirectionalLight).isDirectionalLight) light = o as THREE.DirectionalLight;
      });
      const toLight = new THREE.Vector3();
      ctx.onFrame("sky", () => {
        const L = light as THREE.DirectionalLight | null;
        if (!L) return;
        toLight.subVectors(L.position, L.target.position).normalize();
        // a soft shade from twilight's broad glow, a full one from the sun's disc
        shade?.update(toLight, 0.55 + 0.45 * SUN_DISC.amount);
        setSunHaze(L, toLight, SUN_DISC.amount);
      });
      ctx.onDispose(() => shade?.dispose());
      const handle = { shade, toLight, hiddenGlsl };
      ctx.debug("renderNext", handle);
      return handle;
    },
  },
);
