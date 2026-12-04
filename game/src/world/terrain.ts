// Height field queries + the terrain mesh.
import * as THREE from "three";
import type { WorldMeta } from "../types";

export class Heightfield {
  readonly n: number;
  readonly size: number;
  readonly half: number;
  readonly cell: number;
  readonly h: Float32Array;

  constructor(meta: WorldMeta, raw: ArrayBuffer) {
    this.n = meta.heightGrid;
    this.size = meta.size;
    this.half = meta.size / 2;
    this.cell = meta.size / (this.n - 1);
    const v = new DataView(raw);
    const k = (meta.heightMax - meta.heightMin) / 65535;
    const count = this.n * this.n;
    this.h = new Float32Array(count);
    for (let i = 0; i < count; i++) this.h[i] = meta.heightMin + v.getUint16(i * 2, true) * k;
  }

  heightAt(x: number, z: number): number {
    const n = this.n;
    let gx = (x + this.half) / this.cell;
    let gz = (z + this.half) / this.cell;
    gx = gx < 0 ? 0 : gx > n - 1 ? n - 1 : gx;
    gz = gz < 0 ? 0 : gz > n - 1 ? n - 1 : gz;
    let ix = Math.floor(gx), iz = Math.floor(gz);
    if (ix > n - 2) ix = n - 2;
    if (iz > n - 2) iz = n - 2;
    const fx = gx - ix, fz = gz - iz;
    const h = this.h;
    const i = iz * n + ix;
    const a = h[i] + (h[i + 1] - h[i]) * fx;
    const b = h[i + n] + (h[i + n + 1] - h[i + n]) * fx;
    return a + (b - a) * fz;
  }

  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const e = this.cell;
    const hl = this.heightAt(x - e, z), hr = this.heightAt(x + e, z);
    const hn = this.heightAt(x, z - e), hs = this.heightAt(x, z + e);
    return out.set(hl - hr, 2 * e, hn - hs).normalize();
  }
}

/** Small tiling noise texture used as snow detail on the terrain. */
function makeDetailTexture(): THREE.DataTexture {
  const s = 256;
  const data = new Uint8Array(s * s * 4);
  // value noise from a few octaves of random grids
  const base = new Float32Array(s * s);
  for (let oct = 0; oct < 4; oct++) {
    const g = 8 << oct;
    const grid = new Float32Array(g * g).map(() => Math.random());
    const amp = 1 / (1 << oct);
    for (let y = 0; y < s; y++)
      for (let x = 0; x < s; x++) {
        const fx = (x / s) * g, fy = (y / s) * g;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = fx - x0, ty = fy - y0;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const g00 = grid[(y0 % g) * g + (x0 % g)], g10 = grid[(y0 % g) * g + ((x0 + 1) % g)];
        const g01 = grid[((y0 + 1) % g) * g + (x0 % g)], g11 = grid[((y0 + 1) % g) * g + ((x0 + 1) % g)];
        base[y * s + x] += amp * (g00 + (g10 - g00) * sx + (g01 - g00) * sy + (g00 - g10 - g01 + g11) * sx * sy);
      }
  }
  for (let i = 0; i < s * s; i++) {
    const v = Math.max(0, Math.min(255, (base[i] / 1.875) * 255));
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, s, s);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export interface TerrainUniforms {
  uGlowMap: { value: THREE.Texture | null };
  uGlowStrength: { value: number };
  uSparkle: { value: number };
}

/**
 * Build the terrain mesh, sampling the height grid every `step` samples.
 * The material is Lambert + injected shader bits: snow detail, sparkle, and a
 * world-space "glow map" (light pools of street lamps and piste floodlights).
 */
export function buildTerrain(
  hf: Heightfield,
  texture: THREE.Texture,
  step: number,
): { mesh: THREE.Mesh; uniforms: TerrainUniforms } {
  const n = hf.n;
  const m = Math.floor((n - 1) / step) + 1;
  const pos = new Float32Array(m * m * 3);
  const nor = new Float32Array(m * m * 3);
  const uv = new Float32Array(m * m * 2);
  const tmp = new THREE.Vector3();
  for (let r = 0; r < m; r++) {
    for (let c = 0; c < m; c++) {
      const gi = r * step, gj = c * step;
      const x = -hf.half + gj * hf.cell;
      const z = -hf.half + gi * hf.cell;
      const k = r * m + c;
      pos[k * 3] = x;
      pos[k * 3 + 1] = hf.h[gi * n + gj];
      pos[k * 3 + 2] = z;
      hf.normalAt(x, z, tmp);
      nor[k * 3] = tmp.x;
      nor[k * 3 + 1] = tmp.y;
      nor[k * 3 + 2] = tmp.z;
      uv[k * 2] = c / (m - 1);
      uv[k * 2 + 1] = 1 - r / (m - 1);
    }
  }
  const idx = new Uint32Array((m - 1) * (m - 1) * 6);
  let o = 0;
  for (let r = 0; r < m - 1; r++)
    for (let c = 0; c < m - 1; c++) {
      const a = r * m + c, b = a + 1, d = a + m, e = d + 1;
      idx[o++] = a; idx[o++] = d; idx[o++] = b;
      idx[o++] = b; idx[o++] = d; idx[o++] = e;
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();

  const uniforms: TerrainUniforms = {
    uGlowMap: { value: null },
    uGlowStrength: { value: 1 },
    uSparkle: { value: 1 },
  };
  const detail = makeDetailTexture();
  const mat = new THREE.MeshLambertMaterial({ map: texture });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlowMap = uniforms.uGlowMap;
    shader.uniforms.uGlowStrength = uniforms.uGlowStrength;
    shader.uniforms.uSparkle = uniforms.uSparkle;
    shader.uniforms.uDetail = { value: detail };
    shader.uniforms.uHalf = { value: hf.half };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vWPos;
uniform sampler2D uGlowMap;
uniform sampler2D uDetail;
uniform float uGlowStrength;
uniform float uSparkle;
uniform float uHalf;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
float dn = texture2D(uDetail, vWPos.xz / 9.0).r * 0.6 + texture2D(uDetail, vWPos.xz / 61.0).r * 0.4;
diffuseColor.rgb *= 0.86 + 0.28 * dn;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
vec2 guv = (vWPos.xz + uHalf) / (2.0 * uHalf);
float glow = texture2D(uGlowMap, guv).r;
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.68, 0.36) * glow * glow * uGlowStrength;
float camD = distance(cameraPosition, vWPos);
float sp = step(0.9975, hash12(floor(vWPos.xz * 4.0) + floor(cameraPosition.xz * 0.8)));
totalEmissiveRadiance += vec3(0.8, 0.9, 1.0) * sp * uSparkle * smoothstep(45.0, 4.0, camD);`,
      );
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "terrain";
  mesh.matrixAutoUpdate = false;
  return { mesh, uniforms };
}
