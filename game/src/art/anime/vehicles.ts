import * as THREE from "three";
import type { Part } from "../../world/mesh";
import type { ArtModels, ArtValues } from "../hooks";

/** Written into the `dirt` attribute to mark window parts that nobody sees through. */
const WINDOW_MARK = -1;

const SLANT = 0.75;
const STROKES_GLSL = `
// one flat tone with a wide and a thin stroke, drawn where s, in metres, passes them
vec3 animeStrokes( float s, float show ) {
  #if NUM_HEMI_LIGHTS > 0
    vec3 sky = hemisphereLights[ 0 ].skyColor;
  #else
    vec3 sky = vec3( 0.1, 0.15, 0.16 );
  #endif
  float w = fwidth( s ) + 1e-4;
  s = mod( s + 0.2, 1.7 );
  float wide = smoothstep( 0.0, w, s - 0.3 ) * smoothstep( 0.0, w, 0.5 - s );
  float thin = smoothstep( 0.0, w, s - 0.57 ) * smoothstep( 0.0, w, 0.62 - s );
  float stroke = show * max( wide, thin ) * ( 1.0 - smoothstep( 0.2, 0.6, w ) );
  return mix( vec3( 0.004, 0.007, 0.009 ) + sky * 0.2, sky * 1.25, stroke );
}
`;
const GLASS_GLSL = `${STROKES_GLSL}
varying vec3 vPanePos;
varying vec3 vPaneNormal;
vec3 animePane() {
  vec3 n = abs( vPaneNormal );
  return animeStrokes( ( n.x > n.z ? vPanePos.z : vPanePos.x ) + vPanePos.y * ${SLANT}, gl_FrontFacing && n.y < 0.9 ? 1.0 : 0.0 );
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

/** The heights of a traffic pool's vertices, one attribute for each row of three across. A row every 3 m follows a crest. */
const LAY_NAMES = ["lay0", "lay1", "lay2", "lay3", "lay4", "lay5", "lay6"];

/** Cuts a soft glow texture into a flat pool with a brighter core, sharp at any distance. */
export const animeLampPools = (m: THREE.Material): void => {
  const [chunk, uv] = m instanceof THREE.PointsMaterial ? ["#include <map_particle_fragment>", "gl_PointCoord"] : ["#include <map_fragment>", "vMapUv"];
  patch(
    m,
    "animeLampPools",
    [
      ["#include <common>", `#include <common>\n#ifdef LAID_POOLS\nattribute vec3 ${LAY_NAMES.join(", ")};\n#endif`],
      [
        "#include <begin_vertex>",
        `#include <begin_vertex>
#ifdef LAID_POOLS
{
  int row = gl_VertexID / 3;
  vec3 lay[ ${LAY_NAMES.length} ] = vec3[]( ${LAY_NAMES.join(", ")} );
  transformed.y = lay[ row ][ gl_VertexID - row * 3 ];
}
#endif`,
      ],
    ],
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

/** Lays a headlight pool, or the shared mesh of all traffic's pools, on the ground, so a hard edge never hangs in the air over a crest. */
export const animeLayHeadlights: ArtModels["layHeadlights"] = (beam, world) => {
  if (beam instanceof THREE.InstancedMesh) return layShared(beam, world);
  if (beam.frustumCulled) subdivide(beam, 4, 12);
  const pos = beam.geometry.getAttribute("position") as THREE.BufferAttribute;
  beam.updateWorldMatrix(true, false);
  const e = beam.matrixWorld.elements;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const ground = world.heightAt(e[0] * x + e[4] * y + e[8] * z + e[12], e[2] * x + e[6] * y + e[10] * z + e[14]);
    pos.setY(i, (ground + 0.12 - e[13] - e[1] * x - e[9] * z) / e[5]);
  }
  pos.needsUpdate = true;
};

type Ground = Parameters<ArtModels["layHeadlights"]>[1];

function layShared(beams: THREE.InstancedMesh, world: Ground): void {
  const m = beams.material as THREE.Material;
  if (!m.defines?.LAID_POOLS) {
    subdivide(beams, 2, LAY_NAMES.length - 1);
    for (const name of LAY_NAMES)
      beams.geometry.setAttribute(
        name,
        new THREE.InstancedBufferAttribute(new Float32Array(beams.instanceMatrix.count * 3), 3).setUsage(THREE.DynamicDrawUsage),
      );
    m.defines = { ...m.defines, LAID_POOLS: 1 };
    m.needsUpdate = true;
  }
  const pos = beams.geometry.getAttribute("position");
  const e = beams.instanceMatrix.array;
  for (let row = 0; row < LAY_NAMES.length; row++) {
    const lay = beams.geometry.getAttribute(LAY_NAMES[row]) as THREE.InstancedBufferAttribute;
    for (let k = 0; k < beams.count; k++) {
      const o = k * 16;
      for (let i = 0; i < 3; i++) {
        const x = pos.getX(row * 3 + i),
          y = pos.getY(row * 3 + i),
          z = pos.getZ(row * 3 + i);
        const ground = world.heightAt(e[o] * x + e[o + 4] * y + e[o + 8] * z + e[o + 12], e[o + 2] * x + e[o + 6] * y + e[o + 10] * z + e[o + 14]);
        lay.array[k * 3 + i] = (ground + 0.12 - e[o + 13] - e[o + 1] * x - e[o + 9] * z) / e[o + 5];
      }
    }
    lay.needsUpdate = true;
  }
}

function subdivide(beam: THREE.Mesh, across: number, along: number): void {
  beam.frustumCulled = false;
  beam.geometry.computeBoundingBox();
  const { min, max } = beam.geometry.boundingBox!;
  beam.geometry.dispose();
  beam.geometry = new THREE.PlaneGeometry(max.x - min.x, max.z - min.z, across, along)
    .rotateX(-Math.PI / 2)
    .translate((min.x + max.x) / 2, min.y, (min.z + max.z) / 2);
}

const PANE_SPAN = 16;

/**
 * Parked cars share one mesh whose vertices carry a colour and nothing else, so a window is written as a red
 * that no paint uses (red 1, green 0) with the place of its strokes in blue; `animeProps` reads it back.
 */
export const animeParkedPart = <P extends Part & { role: string }>(part: P): P => {
  if (part.role !== "glass" && part.role !== "tint") return part;
  const geo = part.geo.index ? part.geo.toNonIndexed() : part.geo;
  const at = geo.getAttribute("position");
  const code = new Float32Array(at.count * 3);
  const [a, b, c, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < at.count; i += 3) {
    a.fromBufferAttribute(at, i);
    b.fromBufferAttribute(at, i + 1).sub(a);
    n.crossVectors(b, c.fromBufferAttribute(at, i + 2).sub(a));
    const side = Math.abs(n.x) > Math.abs(n.z);
    for (let k = i; k < i + 3; k++) {
      const s = (side ? at.getZ(k) : at.getX(k)) + at.getY(k) * SLANT;
      code.set([1, 0, 0.5 + s / PANE_SPAN], k * 3);
    }
  }
  geo.setAttribute("color", new THREE.BufferAttribute(code, 3));
  return { ...part, geo, color: new THREE.Color(1, 1, 1), vertexColors: true };
};

export const animeProps = (m: THREE.MeshLambertMaterial): void => {
  // the snow lying in this mesh is outlined in its own shade, or the rim of every heap is a black splinter
  m.defines = { ...m.defines, ANIME_SNOW_PEN: "" };
  const today = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  patch(
    m,
    `animeProps:${key}`,
    [],
    [
      ["#include <lights_pars_begin>", `#include <lights_pars_begin>${STROKES_GLSL}`],
      [
        "#include <opaque_fragment>",
        `if ( vColor.r > 0.9995 && vColor.g < 0.0005 && abs( vColor.b - 0.5 ) < 0.3 ) outgoingLight = animeStrokes( ( vColor.b - 0.5 ) * ${PANE_SPAN}.0, 1.0 );
#include <opaque_fragment>`,
      ],
    ],
  );
  const drawn = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    today.call(m, shader, renderer);
    drawn.call(m, shader, renderer);
  };
};
