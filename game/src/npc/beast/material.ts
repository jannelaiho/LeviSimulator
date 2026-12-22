import * as THREE from "three";
import { artMaterial } from "../../art/hooks";
import { BONES } from "./data";

export const COAT_COLORS = 8;
export const TEXELS = BONES * 3 + COAT_COLORS;

const HEAD = `
attribute vec4 aBone;
attribute vec4 aWeight;
attribute vec4 aPaint;
attribute float aPart;
attribute float aRow;
uniform highp sampler2D uBones;
varying vec3 vCoat;
varying vec3 vFur;
vec4 cell(int i) { return texelFetch(uBones, ivec2(i, int(aRow + 0.5)), 0); }
mat4 boneAt(float index) {
  int b = int(index + 0.5) * 3;
  vec4 x = cell(b), y = cell(b + 1), z = cell(b + 2);
  return mat4(x.x, y.x, z.x, 0.0, x.y, y.y, z.y, 0.0, x.z, y.z, z.z, 0.0, x.w, y.w, z.w, 1.0);
}
vec3 coatColor(vec4 paint) {
  vec3 a = cell(${BONES * 3} + int(paint.x + 0.5)).rgb;
  vec3 b = cell(${BONES * 3} + int(paint.y + 0.5)).rgb;
  return mix(a, b, paint.z / 255.0) * mix(0.45, 1.0, paint.w / 255.0);
}
`;
// The first colour's spare number holds which optional parts (antlers) this animal wears.
const SKIN = `
mat4 skin = boneAt(aBone.x) * aWeight.x + boneAt(aBone.y) * aWeight.y + boneAt(aBone.z) * aWeight.z + boneAt(aBone.w) * aWeight.w;
int wears = int(cell(${BONES * 3}).w + 0.5);
bool shown = aPart < 0.5 || ((wears >> int(aPart - 0.5)) & 1) == 1;
`;
const PLACE = `vec3 transformed = shown ? (skin * vec4(position, 1.0)).xyz : vec3(0.0);`;

const GRAIN = `
uniform float uBeastGlow;
varying vec3 vCoat;
varying vec3 vFur;
float furHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float furNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(furHash(i), furHash(i + vec2(1.0, 0.0)), f.x), mix(furHash(i + vec2(0.0, 1.0)), furHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 furGrain(vec3 c) {
  vec2 lie = vec2(vFur.y + vFur.x * 0.6, vFur.z - vFur.y * 0.45);
  float fade = 1.0 - smoothstep(0.2, 0.9, fwidth(lie.x) * 70.0);
  lie.x += furNoise(lie * 5.0) * 0.09;
  float hair = furNoise(lie * vec2(70.0, 17.0)) * 0.6 + furNoise(lie * vec2(24.0, 11.0) + 7.0) * 0.4;
  return c * (1.0 + (hair - 0.5) * 0.3 * fade);
}
`;

export function beastMaterial(bones: { value: THREE.Texture | null }, glow: { value: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBones = bones;
    sh.uniforms.uBeastGlow = glow;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${HEAD}`)
      .replace("#include <beginnormal_vertex>", `${SKIN}\nvec3 objectNormal = mat3(skin) * normal;\nvCoat = coatColor(aPaint);\nvFur = position;`)
      .replace("#include <begin_vertex>", PLACE);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${GRAIN}`)
      .replace("#include <color_fragment>", "diffuseColor.rgb *= furGrain(vCoat);")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uBeastGlow;");
  };
  m.customProgramCacheKey = () => "beast";
  artMaterial("animals", m);
  return m;
}

export function beastDepth(bones: { value: THREE.Texture | null }): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBones = bones;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${HEAD}`).replace("#include <begin_vertex>", `${SKIN}\n${PLACE}`);
  };
  m.customProgramCacheKey = () => "beast-depth";
  return m;
}
