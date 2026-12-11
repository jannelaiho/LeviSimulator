import * as THREE from "three";
import { defineFeature } from "../../features/context";
import { RENDER_NEXT_ENABLED } from "../../flags";
import { SUN_DISC } from "../atmosphere";
import { setSunHaze } from "./sunHaze";
import { TerrainShade } from "./terrainShade";

declare module "../../features/context" {
  interface Handles {
    renderNext: { shade: TerrainShade; toLight: THREE.Vector3 };
  }
}

export default defineFeature(
  "renderNext",
  RENDER_NEXT_ENABLED && {
    mount(ctx) {
      const hf = ctx.world.ground.hf;
      const shade = new TerrainShade(hf.h, hf.n, hf.size, ctx.renderer);
      let light: THREE.DirectionalLight | null = null;
      ctx.scene.traverse((o) => {
        if (!light && (o as THREE.DirectionalLight).isDirectionalLight) light = o as THREE.DirectionalLight;
      });
      const toLight = new THREE.Vector3();
      ctx.onFrame("sky", () => {
        const L = light as THREE.DirectionalLight | null;
        if (!L) return;
        // the sky has just set the position to the direction of the light; the shadow box moves it later in the frame
        toLight.copy(L.position).normalize();
        shade.update(toLight, SUN_DISC.amount);
        setSunHaze(L, toLight, SUN_DISC.amount);
      });
      ctx.onDispose(() => shade.dispose());
      const handle = { shade, toLight };
      ctx.debug("renderNext", handle);
      return handle;
    },
  },
);
