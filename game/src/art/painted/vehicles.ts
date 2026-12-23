import * as THREE from "three";
import type { ArtValues } from "../hooks";
import { drawn } from "./light";
import { repaint } from "./tag";

/** Windows carry their mark in `dirt`, which is 0 to 1 on paint: -1 at the sill and -2 at the top of the pane. */
const PANE = -1;

const PANE_GLSL = `
varying float vDirt;
varying vec3 vAt;
// a dark window with the sky lying in its upper part; the edge slants, so a row of windows does not read as a stripe
vec4 pane( float up, float slant ) {
#if NUM_HEMI_LIGHTS > 0
  vec3 air = hemisphereLights[0].skyColor;
#else
  vec3 air = vec3( 0.3 );
#endif
  float e = up - 0.55 + slant * 0.16;
  float w = fwidth( e ) + 1e-4;
  float shine = smoothstep( -w, w, e );
  air = mix( air, vec3( dot( air, vec3( 0.3, 0.6, 0.1 ) ) ), 0.35 );
  return vec4( mix( vec3( 0.01, 0.013, 0.015 ) + air * 0.022, air * 0.14, shine ), shine );
}
`;

/** Transparent things leave the scene's alpha alone, because it tells the brush what is drawn and what is painted. */
function keepTags(m: THREE.Material): void {
  m.blendDst = m.blending === THREE.AdditiveBlending ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  m.blending = THREE.CustomBlending;
}

function swap(glsl: string, from: string, to: string): string {
  if (!glsl.includes(from)) throw new Error(`painted: a vehicle's shader has no "${from}"`);
  return glsl.replace(from, () => to);
}

function withPlace(m: THREE.Material, key: string, fragment: (glsl: string) => string): void {
  repaint(m, (sh) => {
    sh.vertexShader = swap(sh.vertexShader, "#include <common>", "#include <common>\nattribute float dirt;\nvarying float vDirt;\nvarying vec3 vAt;");
    sh.vertexShader = swap(sh.vertexShader, "#include <begin_vertex>", "#include <begin_vertex>\nvDirt = dirt;\nvAt = position;");
    sh.fragmentShader = fragment(swap(sh.fragmentShader, "#include <lights_pars_begin>", `#include <lights_pars_begin>${PANE_GLSL}`));
  });
  m.customProgramCacheKey = () => key;
}

const plain = (m: THREE.Material): boolean => m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile || m.customProgramCacheKey() === "vehPaintDirt";

/** What people ride, drive or carry about: flat paint, a line, and one edge of road salt along the bottom. */
export function drawThing(m: THREE.Material): void {
  if (m.transparent) return keepTags(m);
  if (m instanceof THREE.MeshStandardMaterial) m.metalness = 0;
  if (m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshPhongMaterial || m instanceof THREE.MeshStandardMaterial) {
    if (plain(m)) {
      m.onBeforeCompile = THREE.Material.prototype.onBeforeCompile;
      withPlace(m, "painted:thing", (glsl) => {
        const salted = swap(
          glsl,
          "#include <color_fragment>",
          `#include <color_fragment>
{
  float along = vAt.x + vAt.z;
  float salt = vDirt - 0.42 - 0.07 * sin( along * 4.3 ) - 0.04 * sin( along * 11.0 + 1.0 );
  float w = fwidth( salt ) + 1e-4;
  diffuseColor.rgb = mix( diffuseColor.rgb, mix( diffuseColor.rgb, vec3( 0.32, 0.3, 0.26 ), 0.72 ), smoothstep( -w, w, salt ) );
}`,
        );
        const matt = m instanceof THREE.MeshStandardMaterial ? salted : swap(salted, "#include <envmap_fragment>", "");
        return swap(
          matt,
          "#include <opaque_fragment>",
          `if ( vDirt < ${PANE.toFixed(1)} + 0.02 ) outgoingLight = pane( ${PANE.toFixed(1)} - vDirt, vAt.z + vAt.x ).rgb;\n#include <opaque_fragment>`,
        );
      });
    } else {
      const key = m.customProgramCacheKey();
      m.customProgramCacheKey = () => `painted:${key}`;
    }
    drawn(m);
  }
}

/** Seen from outside, the sky in a window hides the cabin and the dark part shows who drives; from inside it is clear. */
const clearPane = (up: string) => (glsl: string) =>
  swap(
    glsl,
    "#include <opaque_fragment>",
    `vec4 glass = pane( ${up}, vAt.z + vAt.x );
outgoingLight = glass.rgb;
diffuseColor.a = ( gl_FrontFacing ? mix( 0.42, 0.88, glass.a ) : 0.05 );
#include <opaque_fragment>`,
  );

export function drawGlass(m: THREE.Material): void {
  if (!m.transparent) return drawThing(m);
  keepTags(m);
  withPlace(m, "painted:glass", clearPane(`${PANE.toFixed(1)} - vDirt`));
}

/** The hood of a chairlift, a ball of about one metre hung two metres under the rope. */
export function drawBubble(m: THREE.MeshLambertMaterial): void {
  m.forceSinglePass = true;
  keepTags(m);
  withPlace(m, "painted:bubble", clearPane("( vAt.y + 2.9 ) * 0.5"));
}

/** Light on the snow is painted by the brush like the snow itself; what hangs in the air stays small. */
export function paintLampPool(m: THREE.Material): void {
  keepTags(m);
  if (m instanceof THREE.PointsMaterial) m.size *= 0.6;
}

const ROUND = `
float spark = length( gl_PointCoord - 0.5 );
diffuseColor.a *= max( smoothstep( 0.31, 0.26, spark ), 0.3 * smoothstep( 0.5, 0.2, spark ) );
if ( diffuseColor.a < 0.004 ) discard;
#include <opaque_fragment>`;

/** A dab of light with a faint ring round it; a bare point is drawn as a square. */
export function paintSpark(m: THREE.Material): void {
  if (m.transparent) keepTags(m);
  if (m instanceof THREE.PointsMaterial)
    repaint(
      m,
      (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace("#include <opaque_fragment>", ROUND);
      },
      "spark",
    );
}

function sillAndTop(geometry: THREE.BufferGeometry): [number, number] {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  return [min.y, Math.max(max.y - min.y, 1e-3)];
}

/** One flat colour per part, and windows that know how high up the pane they are. */
export function vehiclePart(part: ArtValues["vehiclePart"]): ArtValues["vehiclePart"] {
  const { geometry, role, color } = part;
  const paint = geometry.getAttribute("color") as THREE.BufferAttribute;
  for (let i = 0; i < paint.count; i++) paint.setXYZ(i, color.r, color.g, color.b);
  if (role !== "tint" && role !== "glass") return part;
  const at = geometry.getAttribute("position");
  const dirt = geometry.getAttribute("dirt") as THREE.BufferAttribute;
  const [sill, tall] = sillAndTop(geometry);
  for (let i = 0; i < at.count; i++) dirt.setX(i, PANE - (at.getY(i) - sill) / tall);
  return part;
}

const SILL = new THREE.Color("#28313a");
const SKY = new THREE.Color("#8fa3ad");

/** A parked car is brushwork like the houses: its windows only go from dark to sky. */
export function parkedPart(part: ArtValues["parkedPart"]): ArtValues["parkedPart"] {
  if (part.role !== "glass" && part.role !== "tint") return part;
  const { geo } = part;
  const at = geo.getAttribute("position");
  const [sill, tall] = sillAndTop(geo);
  const colors = new THREE.BufferAttribute(new Float32Array(at.count * 3), 3);
  const c = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    c.lerpColors(SILL, SKY, (at.getY(i) - sill) / tall);
    colors.setXYZ(i, c.r, c.g, c.b);
  }
  geo.setAttribute("color", colors);
  return { ...part, color: new THREE.Color(1, 1, 1), vertexColors: true };
}
