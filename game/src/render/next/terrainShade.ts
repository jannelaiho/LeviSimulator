// Sun shadows of the terrain on everything outdoors: the fell, the hills and the valley sides shade the village
// and the slopes when the sun is low, far beyond the reach of the shadow map (tens of metres around the player).
// The shade map is worked out in a worker (terrainShade.worker.ts) and read once per pixel by every lit material,
// through a patch to three's light chunk, so it costs one texture read and works on every tier and on WebGL 1.
import * as THREE from "three";
import { place } from "../../place";
import { TOUCH } from "../../ui/device";

// Texels per side over the whole map: about 10.5 m each on desktop, 21 m on phones.
const RES = TOUCH ? 256 : 512;
// redo the map once the light has turned this far (radians)
const TURN = 0.004;
// half width of the shade's soft edge (radians): the sun's disc gives a sharp edge, twilight's broad glow a wide one
const PEN_SUN = 0.012;
const PEN_TWILIGHT = 0.06;
// how much of the light the terrain can take away: all of the sun, a little of twilight
const STRENGTH_TWILIGHT = 0.3;

/** [half size of the world, 1 / size, strength 0..1, 0]; shared by reference with every material's uniforms. */
export const TERRAIN_SHADE_P = new Float32Array([place.playSize / 2, 1 / place.playSize, 0, 0]);
let tex: THREE.DataTexture | null = null;

/** Adds the terrain shade to the first directional light of every built-in lit material. Call before anything compiles. */
export function patchTerrainShade(): void {
  if (tex) return;
  tex = new THREE.DataTexture(new Uint8Array(RES * RES).fill(255), RES, RES, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  const C = THREE.ShaderChunk as Record<string, string>;
  C.fog_pars_fragment += `
#ifdef USE_FOG
  uniform sampler2D uTerrShade;
  uniform vec4 uTerrShadeP;
#endif
`;
  const at = "getDirectionalLightInfo( directionalLight, directLight );";
  if (!C.lights_fragment_begin.includes(at)) throw new Error("terrain shade: three's light chunk changed");
  C.lights_fragment_begin = C.lights_fragment_begin.replace(
    at,
    `${at}
		#ifdef USE_FOG
		if ( UNROLLED_LOOP_INDEX == 0 && uTerrShadeP.z > 0.0 ) {
			float terrShade = texture2D( uTerrShade, ( vFogWorld.xz + uTerrShadeP.x ) * uTerrShadeP.y ).r;
			directLight.color *= 1.0 - uTerrShadeP.z * ( 1.0 - terrShade );
		}
		#endif`,
  );
  // Material uniforms are cloned from ShaderLib, and a clone of this texture shares its pixels (one Source), so an
  // upload through the original reaches every material; the Float32Array is shared by reference.
  for (const lib of Object.values(THREE.ShaderLib))
    if (lib.uniforms && "fogColor" in lib.uniforms) Object.assign(lib.uniforms, { uTerrShade: { value: tex }, uTerrShadeP: { value: TERRAIN_SHADE_P } });
  Object.assign(THREE.UniformsLib.fog, { uTerrShade: { value: tex }, uTerrShadeP: { value: TERRAIN_SHADE_P } });
}

export class TerrainShade {
  private worker: Worker;
  private busy = false;
  private job = 0;
  private done = new THREE.Vector3(0, -1, 0);
  private want = new THREE.Vector3();
  private donePen = 0;
  private fresh: Uint8Array | null = null;
  /** milliseconds the last map took in the worker */
  lastMs = 0;
  private sent = 0;

  constructor(
    heights: Float32Array,
    n: number,
    size: number,
    private renderer: THREE.WebGLRenderer,
  ) {
    TERRAIN_SHADE_P[0] = size / 2;
    TERRAIN_SHADE_P[1] = 1 / size;
    this.worker = new Worker(new URL("./terrainShade.worker.ts", import.meta.url), { type: "module" });
    this.worker.onmessage = (e: MessageEvent<{ id: number; out: Uint8Array }>) => {
      this.busy = false;
      this.lastMs = performance.now() - this.sent;
      if (e.data.id === this.job) this.fresh = e.data.out;
    };
    this.worker.postMessage({ heights: heights.slice(), n, size });
  }

  /** Per frame: lightDir points from the ground towards the light; sun is how much of it is the sun's disc (0..1). */
  update(lightDir: THREE.Vector3, sun: number): void {
    TERRAIN_SHADE_P[2] = STRENGTH_TWILIGHT + (1 - STRENGTH_TWILIGHT) * sun;
    const pen = PEN_TWILIGHT + (PEN_SUN - PEN_TWILIGHT) * sun;
    if (this.fresh && tex) {
      (tex.image.data as Uint8Array).set(this.fresh);
      this.fresh = null;
      tex.needsUpdate = true;
      this.renderer.initTexture(tex);
    }
    if (this.busy || (lightDir.angleTo(this.done) < TURN && Math.abs(pen - this.donePen) < 0.004)) return;
    this.want.copy(lightDir).normalize();
    this.done.copy(this.want);
    this.donePen = pen;
    this.busy = true;
    this.sent = performance.now();
    const w = this.want;
    this.worker.postMessage({ job: { id: ++this.job, res: RES, dx: w.x, dy: w.y, dz: w.z, pen } });
  }

  /** The shade at a ground point, 0..1, as the materials read it (nearest texel); for tests. */
  sample(x: number, z: number): number {
    if (!tex) return 1;
    const c = Math.min(RES - 1, Math.max(0, Math.floor((x * TERRAIN_SHADE_P[1] + 0.5) * RES)));
    const r = Math.min(RES - 1, Math.max(0, Math.floor((z * TERRAIN_SHADE_P[1] + 0.5) * RES)));
    return (tex.image.data as Uint8Array)[r * RES + c] / 255;
  }

  dispose(): void {
    this.worker.terminate();
  }
}
