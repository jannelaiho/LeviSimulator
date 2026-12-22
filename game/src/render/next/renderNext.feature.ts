import * as THREE from "three";
import { artOnWorld } from "../../art/hooks";
import { defineFeature } from "../../features/context";
import type { Body } from "../../npc/common";
import { litSpruces } from "../../world/litSpruces";
import { forestRegistry } from "../../world/trees";
import { SUN_DISC } from "../atmosphere";
import { castPeople } from "./castPeople";
import { setSunHaze } from "./sunHaze";
import { TerrainShade } from "./terrainShade";

declare module "../../features/context" {
  interface Handles {
    renderNext: { shade: TerrainShade; toLight: THREE.Vector3 };
  }
}

export default defineFeature("renderNext", {
  mount(ctx) {
    const { hf, uniforms: glow } = ctx.world.ground;
    const shade = new TerrainShade(hf.h, hf.n, hf.size, ctx.renderer);
    let light: THREE.DirectionalLight | null = null;
    ctx.scene.traverse((o) => {
      if (!light && (o as THREE.DirectionalLight).isDirectionalLight) light = o as THREE.DirectionalLight;
    });
    const toLight = new THREE.Vector3();
    ctx.onFrame("sky", () => {
      const L = light as THREE.DirectionalLight | null;
      if (!L) return;
      toLight.copy(L.position).normalize();
      shade.update(toLight, SUN_DISC.amount);
      setSunHaze(L, toLight, SUN_DISC.amount);
    });
    artOnWorld()?.({
      renderer: ctx.renderer,
      heightAt: ctx.world.heightAt,
      groundGlow: { map: glow.uGlowMap, strength: glow.uGlowStrength, half: hf.half },
      shapesNear: (x, z, r, out) => ctx.world.climbShapes?.(x, z, r, out) ?? 0,
      eachTree: (x, z, r, fn) => {
        forestRegistry.current?.eachTrunk(x, z, r, fn);
        for (let i = 0; i < litSpruces.length; i += 3)
          if (Math.hypot(litSpruces[i] - x, litSpruces[i + 1] - z) < r) fn(litSpruces[i], litSpruces[i + 1], 0.3, litSpruces[i + 2]);
      },
      people: castPeople({
        hittables: (out) => ctx.npcs.hittables(out as Body[]),
        remotes: () => ctx.maybe("net")?.remotes.list,
        eachCopy: (fn) => ctx.maybe("npcShare")?.eachCopy(fn),
      }),
      player: () => {
        const p = ctx.state().player;
        return p.mode === "walk" || p.mode === "ski" ? p : null;
      },
      pistes: ctx.world.features.pistes,
      toLight,
    });
    ctx.onDispose(() => shade.dispose());
    const handle = { shade, toLight };
    ctx.debug("renderNext", handle);
    return handle;
  },
});
