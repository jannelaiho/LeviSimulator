import type * as THREE from "three";
import { drawn } from "./light";
import { repaint } from "./tag";

const VARYINGS = `
varying vec3 vCoatFrom;
varying vec3 vCoatTo;
varying vec2 vCoatAt;
varying vec3 vRest;
varying float vTrunk;`;

/** The first three bones carry the trunk: hips, chest and neck. Legs, heads and wings are too thin for strokes. */
const COAT_VERTEX = `vCoat = coatColor(aPaint);
vCoatFrom = coatColor(vec4(aPaint.x, aPaint.x, 0.0, 255.0));
vCoatTo = coatColor(vec4(aPaint.y, aPaint.y, 0.0, 255.0));
vCoatAt = aPaint.zw / 255.0;
vRest = normal;
vTrunk = dot(aWeight, vec4(lessThan(aBone, vec4(2.5))));`;

const COAT_FRAGMENT = `${VARYINGS}
float zigzag(float x) { return abs(fract(x) - 0.5) * 2.0; }
float tuft() {
  float x = (vFur.z + vFur.y * 0.4) * 7.0;
  return mix(zigzag(x) * (0.5 + 0.5 * furHash(vec2(floor(x), 3.0))), 0.4, smoothstep(0.2, 0.6, fwidth(x)));
}
// one short zigzag of the pen in some cells of a grid laid on the animal's side; cells are in metres
float strokes(vec2 q, float cell) {
  vec2 p = q / cell;
  p.x += 0.5 * mod(floor(p.y), 2.0);
  vec2 id = floor(p);
  float r = furHash(id), len = mix(0.2, 0.42, furHash(id + 5.0));
  vec2 at = fract(p) - 0.5 - vec2(0.0, (furHash(id + 9.0) - 0.5) * 0.4);
  float teeth = (zigzag(at.x * 5.0 + r) - 0.5) * 0.17 * (1.0 - 0.6 * smoothstep(0.0, len, abs(at.x)));
  float w = 0.04 * (1.0 - smoothstep(0.3 * len, len, abs(at.x))), aa = fwidth(p.y) * 0.7 + 1e-4;
  return (1.0 - smoothstep(w, w + aa, abs(at.y - teeth - at.x * 0.2))) * step(abs(at.x), len) * step(0.6, furHash(id + 21.0));
}
float penned() {
  float side = smoothstep(0.6, 0.72, abs(normalize(vRest).x)) * smoothstep(0.75, 0.95, vTrunk);
  if (side <= 0.0) return 0.0;
  float far = log2(max(length(vViewPosition), 1.0) * 0.03), step_ = floor(far);
  vec2 q = vec2(vFur.z + vFur.y * 0.3, vFur.y);
  return side * mix(strokes(q, exp2(step_)), strokes(q, exp2(step_ + 1.0)), smoothstep(0.4, 0.6, far - step_));
}
vec3 paintedCoat() {
  float at = vCoatAt.x + (tuft() - 0.4) * 0.3;
  float w = fwidth(at) * 0.5 + 1e-4;
  vec3 coat = mix(vCoatFrom, vCoatTo, smoothstep(0.5 - w, 0.5 + w, at)) * mix(0.6, 1.0, step(0.35, vCoatAt.y));
  // a white coat is a little warmer and darker than lit snow, or a hare is only an outline
  return min(mix(coat, coat * 0.45, penned()), vec3(0.66, 0.62, 0.54));
}
`;

const VERTEX: [string, string][] = [
  ["void main() {", `${VARYINGS}\nvoid main() {`],
  ["vCoat = coatColor(aPaint);", COAT_VERTEX],
];
const FRAGMENT: [string, string][] = [
  ["void main() {", `${COAT_FRAGMENT}\nvoid main() {`],
  ["furGrain(vCoat)", "paintedCoat()"],
  [
    "#include <normal_fragment_maps>",
    `#include <normal_fragment_maps>
#if NUM_DIR_LIGHTS > 0
  normal = normalize( normal + directionalLights[0].direction * ( tuft() - 0.4 ) * 0.25 );
#endif`,
  ],
];

function swap(glsl: string, [from, to]: [string, string]): string {
  if (!glsl.includes(from)) throw new Error(`painted: the animals' shader changed near "${from}"`);
  return glsl.replace(from, () => to);
}

/** Flat coats that meet along drawn tufts, and a few strokes of the pen for fur. */
export function drawAnimal(m: THREE.MeshLambertMaterial): void {
  repaint(m, (sh) => {
    sh.vertexShader = VERTEX.reduce(swap, sh.vertexShader);
    sh.fragmentShader = FRAGMENT.reduce(swap, sh.fragmentShader);
  });
  drawn(m, true);
}
