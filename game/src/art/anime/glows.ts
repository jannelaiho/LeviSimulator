import * as THREE from "three";
import type { ArtMaterials } from "../hooks";
import { edit } from "./edit";

/** A disc with a hot heart, `c` from the middle of a square that reaches 0.5. */
const DISC_GLSL = `
float animeDisc( vec2 c, float heart, float rest ) {
  float d = length( c );
  float w = fwidth( d ) + 1e-4;
  return rest * smoothstep( 0.46 + w, 0.46 - w, d ) + ( 1.0 - rest ) * smoothstep( heart + w, heart - w, d );
}
void main() {`;

const drawDisc =
  (chunk: string, disc: string): THREE.Material["onBeforeCompile"] =>
  (shader) => {
    shader.fragmentShader = edit(edit(shader.fragmentShader, "void main() {", DISC_GLSL), chunk, `${chunk}\n${disc}`);
  };

/** The column over a place to go: a bright stripe in a flat one, thinner in four cuts on its way up. */
export function animeBeacon(m: ArtMaterials["beacons"]): void {
  m.fragmentShader = `uniform vec3 uCol; uniform float uA; varying float vY; varying vec3 vN; varying vec3 vV;
          void main() {
            float facing = abs(dot(normalize(vN.xz), normalize(vV.xz)));
            float up = ceil((1.0 - vY) * 4.0) / 4.0;
            float w = fwidth(facing) + 1e-3;
            float core = 0.4 + 0.5 * smoothstep(0.86 - w, 0.86 + w, facing);
            gl_FragColor = vec4(uCol * core * up * uA, 1.0);
          }`;
}

/** The light a dream leads to. */
export function animeGuidingLight(m: ArtMaterials["guidingLight"]): void {
  m.onBeforeCompile = drawDisc("#include <map_fragment>", "diffuseColor = vec4( 1.0, 0.72, 0.4, animeDisc( vMapUv - 0.5, 0.17, 0.22 ) );");
}

/** Lamps that are plain points, such as the drones of the light show, are round. Flames are meshes and stay as they are. */
export function animeSparks(m: ArtMaterials["sparks"]): void {
  if (m instanceof THREE.PointsMaterial)
    m.onBeforeCompile = drawDisc("#include <map_particle_fragment>", "diffuseColor.a *= animeDisc( gl_PointCoord - 0.5, 0.3, 0.35 );");
}

/** The patch under the feet is one flat shape, like every other shadow. */
export function animeFootShadow(m: ArtMaterials["footShadows"]): void {
  m.fragmentShader = `uniform float uStrength;
varying vec2 vP;
varying float vA;
void main() {
  float r = length(vP);
  float w = fwidth(r) + 1e-4;
  gl_FragColor = vec4(0.012, 0.03, 0.036, smoothstep(0.42 + w, 0.42 - w, r) * vA * uStrength * 0.6);
}`;
}
