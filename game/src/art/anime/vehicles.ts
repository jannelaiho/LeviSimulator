import * as THREE from "three";
import type { ArtModels, ArtValues } from "../hooks";

/** Written into the `dirt` attribute to mark window parts that nobody sees through. */
const WINDOW_MARK = -1;

const GLASS_GLSL = `
varying vec3 vPanePos;
varying vec3 vPaneNormal;
vec3 animePane() {
  #if NUM_HEMI_LIGHTS > 0
    vec3 sky = hemisphereLights[ 0 ].skyColor;
  #else
    vec3 sky = vec3( 0.1, 0.15, 0.16 );
  #endif
  vec3 n = abs( vPaneNormal );
  float s = ( n.x > n.z ? vPanePos.z : vPanePos.x ) + vPanePos.y * 0.75;
  float w = fwidth( s ) + 1e-4;
  s = mod( s + 0.2, 1.7 );
  float wide = smoothstep( 0.0, w, s - 0.3 ) * smoothstep( 0.0, w, 0.5 - s );
  float thin = smoothstep( 0.0, w, s - 0.57 ) * smoothstep( 0.0, w, 0.62 - s );
  float stroke = gl_FrontFacing && n.y < 0.9 ? max( wide, thin ) * ( 1.0 - smoothstep( 0.2, 0.6, w ) ) : 0.0;
  return mix( vec3( 0.004, 0.007, 0.009 ) + sky * 0.2, sky * 1.25, stroke );
}
`;
const PANE_VERTEX = `#include <begin_vertex>
vPanePos = position;
vPaneNormal = normal;`;

function patch(m: THREE.Material, key: string, vertex: [string, string][], fragment: [string, string][]): void {
  const swap = (glsl: string, [from, to]: [string, string]) => {
    if (!glsl.includes(from)) throw new Error(`${key}: "${from}" not found`);
    return glsl.replace(from, () => to);
  };
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = vertex.reduce(swap, sh.vertexShader);
    sh.fragmentShader = fragment.reduce(swap, sh.fragmentShader);
  };
  m.customProgramCacheKey = () => key;
}

/** Flat paint, a hard ragged line of road salt along the bottom, and drawn windows where the part is marked as one. */
function bodywork(m: THREE.Material): void {
  patch(
    m,
    "animeBodywork",
    [
      ["#include <common>", "#include <common>\nattribute float dirt;\nvarying float vDirt;\nvarying vec3 vPanePos;\nvarying vec3 vPaneNormal;"],
      ["#include <begin_vertex>", `${PANE_VERTEX}\nvDirt = dirt;`],
    ],
    [
      ["#include <lights_pars_begin>", `#include <lights_pars_begin>\nvarying float vDirt;${GLASS_GLSL}`],
      [
        "#include <color_fragment>",
        `#include <color_fragment>
{
  float along = vPanePos.x + vPanePos.z;
  float ragged = abs( fract( along * 2.3 ) - 0.5 ) * 0.22 + abs( fract( along * 0.9 + 0.3 ) - 0.5 ) * 0.2;
  float salt = vDirt - ragged;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.37, 0.35, 0.3 ), smoothstep( 0.0, fwidth( salt ) + 1e-4, salt - 0.4 ) );
}`,
      ],
      ["#include <envmap_fragment>", ""],
      ["#include <opaque_fragment>", "if ( vDirt < -0.5 ) outgoingLight = animePane();\n#include <opaque_fragment>"],
    ],
  );
}

/** One flat tone with two diagonal strokes; nearly clear when looking out from inside. */
export const animeGlass = (m: THREE.Material): void => {
  if (m.transparent) m.opacity = 0.86;
  patch(
    m,
    "animeGlass",
    [
      ["#include <common>", "#include <common>\nvarying vec3 vPanePos;\nvarying vec3 vPaneNormal;"],
      ["#include <begin_vertex>", PANE_VERTEX],
    ],
    [
      ["#include <lights_pars_begin>", `#include <lights_pars_begin>${GLASS_GLSL}`],
      ["#include <opaque_fragment>", "outgoingLight = animePane();\nif ( !gl_FrontFacing ) diffuseColor.a *= 0.12;\n#include <opaque_fragment>"],
    ],
  );
};

/** Bodywork gets the drawn paint; anything with its own shader keeps it. */
export const animeThings = (m: THREE.Material): void => {
  if (m instanceof THREE.MeshStandardMaterial) m.metalness = 0;
  if (!(m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshPhongMaterial)) return;
  if (m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile || m.customProgramCacheKey() === "vehPaintDirt") bodywork(m);
};

const POOL_GLSL = `#include <common>
vec4 animeFlatPool( vec4 t ) {
  float peak = max( t.r, max( t.g, t.b ) );
  float q = t.a * peak;
  float w = fwidth( q ) + 0.01;
  return vec4( t.rgb / max( peak, 1e-3 ), 0.42 * smoothstep( 0.26 - w, 0.26 + w, q ) + 0.4 * smoothstep( 0.6 - w, 0.6 + w, q ) );
}`;

/** Cuts a soft glow texture into a flat pool with a brighter core, sharp at any distance. */
export const animeLampPools = (m: THREE.Material): void => {
  const [chunk, uv] = m instanceof THREE.PointsMaterial ? ["#include <map_particle_fragment>", "gl_PointCoord"] : ["#include <map_fragment>", "vMapUv"];
  patch(
    m,
    "animeLampPools",
    [],
    [
      ["#include <common>", POOL_GLSL],
      [chunk, `#ifdef USE_MAP\ndiffuseColor *= animeFlatPool( texture2D( map, ${uv} ) );\n#endif`],
    ],
  );
};

/** One flat colour per part: no slush blended in and no gradient up the windows. */
export const animeVehiclePart = (part: ArtValues["vehiclePart"]): ArtValues["vehiclePart"] => {
  const { geometry, role, color } = part;
  const paint = geometry.getAttribute("color") as THREE.BufferAttribute;
  for (let i = 0; i < paint.count; i++) paint.setXYZ(i, color.r, color.g, color.b);
  if (role === "tint") (geometry.getAttribute("dirt") as THREE.BufferAttribute).array.fill(WINDOW_MARK);
  return part;
};

/** Lays the player's headlight pool on the ground, so its hard edge never hangs in the air over a crest. */
export const animeLayHeadlights: ArtModels["layHeadlights"] = (beam, world) => {
  if (beam.frustumCulled) subdivide(beam);
  const pos = beam.geometry.getAttribute("position") as THREE.BufferAttribute;
  beam.updateWorldMatrix(true, false);
  const e = beam.matrixWorld.elements;
  // a car on its side has no ground under its lamps to lay them on
  if (e[5] < 0.4) return;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const ground = world.heightAt(e[0] * x + e[4] * y + e[8] * z + e[12], e[2] * x + e[6] * y + e[10] * z + e[14]);
    pos.setY(i, (ground + 0.12 - e[13] - e[1] * x - e[9] * z) / e[5]);
  }
  pos.needsUpdate = true;
};

function subdivide(beam: THREE.Mesh): void {
  beam.frustumCulled = false;
  beam.geometry.computeBoundingBox();
  const { min, max } = beam.geometry.boundingBox!;
  beam.geometry.dispose();
  beam.geometry = new THREE.PlaneGeometry(max.x - min.x, max.z - min.z, 4, 12).rotateX(-Math.PI / 2).translate((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
}
