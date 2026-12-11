// Trial of three's WebGPURenderer, opened with ?webgpu in a build that has RENDER_NEXT_ENABLED. It is a measuring
// tool, not a renderer to ship: three's node renderer cannot run GLSL, so every ShaderMaterial and onBeforeCompile
// in the game (sky, snowfall, terrain detail, trees, roads and about twenty more) is lost or hidden here until it is
// rewritten in TSL. What it answers is how fast the same scene draws through WebGPU, and what a port must cover.
import type * as THREE from "three";
import type { WebGPURenderer } from "three/webgpu";

export type RendererKind = "webgl" | "webgpu" | "webgpu-webgl2";

export const wantWebGPU = (): boolean => /[?&]webgpu\b/.test(location.search);

/** The node renderer, or null when the page cannot start one. It falls back to its WebGL 2 backend without WebGPU. */
export async function createWebGPURenderer(antialias: boolean): Promise<{ renderer: THREE.WebGLRenderer; kind: RendererKind } | null> {
  try {
    const { WebGPURenderer } = await import("three/webgpu");
    const forceWebGL = !("gpu" in navigator) || !(await navigator.gpu.requestAdapter().catch(() => null));
    const r = new WebGPURenderer({ antialias, forceWebGL });
    await r.init();
    hideGlslMaterials(r);
    // The game is typed against WebGLRenderer; the calls it makes (setSize, render, info, shadowMap, toneMapping)
    // exist on both. The few WebGL-only ones are guarded where they are used.
    // biome-ignore lint/plugin/no-unknown-cast: a third-party renderer standing in for WebGLRenderer, see above
    return { renderer: r as unknown as THREE.WebGLRenderer, kind: forceWebGL ? "webgpu-webgl2" : "webgpu" };
  } catch (e) {
    console.warn("[gfx] WebGPU renderer failed, using WebGL", e);
    return null;
  }
}

/** Names of the objects hidden because their material is GLSL, for the report. */
export const hiddenGlsl = new Set<string>();

// A ShaderMaterial makes the node builder throw on every frame, so such objects are kept out of the frame instead.
function hideGlslMaterials(r: WebGPURenderer): void {
  const render = r.render.bind(r);
  let next = 0;
  r.render = (scene: THREE.Object3D, camera: THREE.Camera) => {
    if (performance.now() >= next) {
      next = performance.now() + 1000;
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!m || !o.visible) return;
        const mats = Array.isArray(m) ? m : [m];
        if (mats.some((x) => (x as THREE.ShaderMaterial).isShaderMaterial)) {
          o.visible = false;
          hiddenGlsl.add(o.name || o.parent?.name || o.type);
        }
      });
    }
    return render(scene, camera);
  };
}
