import * as THREE from "three";

const RESOLUTION = 1024;
const SPAN = 512;

export function makeVillageLightUniforms(enabled: { value: number }) {
  return {
    uVillageLight: { value: null as THREE.DataTexture | null },
    uVillageLightBounds: { value: new THREE.Vector3() },
    uVillageLightEnabled: enabled,
  };
}

export type VillageLightUniforms = ReturnType<typeof makeVillageLightUniforms>;

const smooth = (t: number) => t * t * (3 - 2 * t);

const darkTexture = () => {
  const tex = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  tex.needsUpdate = true;
  return tex;
};

export class VillageLightMap {
  private pixels = new Uint8Array(RESOLUTION * RESOLUTION * 2);
  private minX: number;
  private minZ: number;
  private lit: THREE.DataTexture | null = null;
  private readonly dark = darkTexture();

  constructor(x: number, z: number) {
    this.minX = x - SPAN / 2;
    this.minZ = z - SPAN / 2;
  }

  contains(x: number, z: number): boolean {
    return x > this.minX && x < this.minX + SPAN && z > this.minZ && z < this.minZ + SPAN;
  }

  add(x: number, z: number, nx: number, nz: number, reach: number, width: number, strength: number, lamp = false): void {
    const cell = SPAN / RESOLUTION;
    const radius = Math.hypot(reach, width);
    const x0 = Math.max(1, Math.floor((x - radius - this.minX) / cell));
    const x1 = Math.min(RESOLUTION - 2, Math.ceil((x + radius - this.minX) / cell));
    const z0 = Math.max(1, Math.floor((z - radius - this.minZ) / cell));
    const z1 = Math.min(RESOLUTION - 2, Math.ceil((z + radius - this.minZ) / cell));
    for (let iz = z0; iz <= z1; iz++) {
      const dz = this.minZ + (iz + 0.5) * cell - z;
      for (let ix = x0; ix <= x1; ix++) {
        const dx = this.minX + (ix + 0.5) * cell - x;
        const depth = (nx * dx + nz * dz) / reach;
        if (depth <= 0 || depth >= 1) continue;
        const lateral = Math.abs(nz * dx - nx * dz);
        const spread = width * (0.5 + 0.5 * depth);
        if (lateral >= spread) continue;
        const shape = smooth(Math.min(1, depth * 14)) * smooth(1 - lateral / spread) * (1 - depth) ** 2;
        const index = (iz * RESOLUTION + ix) * 2 + Number(lamp);
        this.pixels[index] = Math.min(255, this.pixels[index] + Math.round(255 * strength * shape));
      }
    }
  }

  build(uniforms: VillageLightUniforms): void {
    const tex = new THREE.DataTexture(this.pixels, RESOLUTION, RESOLUTION, THREE.RGFormat, THREE.UnsignedByteType);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    uniforms.uVillageLight.value = tex;
    this.lit = tex;
    uniforms.uVillageLightBounds.value.set(this.minX, this.minZ, 1 / SPAN);
  }

  setPower(uniforms: VillageLightUniforms, on: boolean): void {
    uniforms.uVillageLight.value = on ? this.lit : this.dark;
  }
}

export const VILLAGE_LIGHT_GLSL = `
uniform sampler2D uVillageLight;
uniform vec3 uVillageLightBounds;
uniform float uVillageLightEnabled;
vec3 villageLight(vec2 xz, float glow) {
  float night = smoothstep(0.39, 0.96, glow);
  if (uVillageLightEnabled < 0.5 || night < 0.001) return vec3(0.0);
  vec2 uv = (xz - uVillageLightBounds.xy) * uVillageLightBounds.z;
  if (any(lessThanEqual(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return vec3(0.0);
  vec2 spill = texture2D(uVillageLight, uv).rg;
  return (spill.r * vec3(0.86, 0.44, 0.16) + spill.g * vec3(0.58, 0.43, 0.27)) * night;
}
`;
