import * as THREE from "three";
import type { InteriorLayout } from "../../interiors/layoutTypes";
import type { ArtMaterials } from "../hooks";

// Everything above the lampshades is in shade, whatever the lamps reach below them is bare paper, and every table and counter
// top catches the light. Shade and light are levels in alpha that screen.ts prints.
const ROOM_TONES = `
#include <opaque_fragment>
{
  vec3 a = sqrt( max( gl_FragColor.rgb, vec3( 0.0 ) ) );
  float lum = dot( a, vec3( 0.32, 0.53, 0.15 ) );
  float up = inverseTransformDirection( normalize( vNormal ), viewMatrix ).y * faceDirection;
  float y = ( vec4( - vViewPosition - viewMatrix[ 3 ].xyz, 0.0 ) * viewMatrix ).y;
  vec3 room = reflectedLight.indirectDiffuse * PI / max( material.diffuseColor, vec3( 2e-3 ) );
  float lamp = dot( mangaE, vec3( 0.333 ) ) + min( 0.2, 0.13 * dot( room, vec3( 0.333 ) ) );
  bool top = up > 0.7 && y > 0.25;
  float floor_ = max( lum, top ? 0.62 : 0.36 );
  if ( lum > 0.09 || top ) a = mix( a, vec3( 1.0, 0.94, 0.72 ), ( floor_ - lum ) / max( 1.0 - lum, 1e-3 ) );
  lum = dot( a, vec3( 0.32, 0.53, 0.15 ) );
  float light = lamp * ( abs( up ) < 0.5 ? 1.0 - 0.85 * smoothstep( 1.9, 3.1, y ) : 1.0 ) * smoothstep( 0.1, 0.62, lum );
  float tone = up < -0.5 || light < 0.3 ? 0.0 : 1.0;
  gl_FragColor = vec4( a * a, 0.4 + 0.6 * tone );
  float way = styleL.w - 1.0;
  if ( way > 0.5 ) {
    // the label prints rooms in the house ink, the warm page gives the lamplit part its flesh tint
    vec3 d = way > 2.5 && tone > 0.5 && lum > 0.2 ? vec3( 1.5, 0.76, 0.76 ) : way > 1.5 && way < 2.5 && lum < 0.7 ? vec3( 0.78, 1.23, 0.78 ) : vec3( 1.0 );
    gl_FragColor.rgb = pow( min( lum, d.r > 1.2 ? 0.64 : d.g > 1.1 ? 0.78 : 0.98 ) * d, vec3( 2.0 ) );
  }
}
`;

export function inkRoom(m: ArtMaterials["room"]): void {
  m.solid.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", ROOM_TONES);
  };
  m.shade.opacity = 1;
  m.glass.opacity = 0.12;
}

// screen.ts prints alpha 0.35 as it is: green 1 is paper, green 0 is ink
const tone = (r: number, g: number, b: number) => 0.6 * (0.32 * r + 0.53 * g + 0.15 * b) + 0.4 * Math.max(r, g, b);
const SIGN = `
#include <opaque_fragment>
{
  vec3 a = sqrt( gl_FragColor.rgb );
  float bright = 0.6 * dot( a, vec3( 0.32, 0.53, 0.15 ) ) + 0.4 * max( a.r, max( a.g, a.b ) );
  float paper = uBoard > 0.66 ? step( abs( bright - uBoard ), 0.13 ) : step( 0.62, bright );
  gl_FragColor = vec4( vec3( paper ), 0.35 );
}
`;
const NEON = `
if ( diffuseColor.a < 0.08 ) discard;
gl_FragColor = vec4( vec3( step( 0.65, diffuseColor.a ) ), 0.35 );
`;

/** How bright the board is behind the lettering, read once from a corner: a screen that moves must not turn over later. */
function boardTone(map: THREE.Texture | null): number {
  const cv = map?.image as HTMLCanvasElement | undefined;
  const px = cv?.getContext?.("2d")?.getImageData(Math.floor(cv.width * 0.01), Math.floor(cv.height * 0.01), 1, 1).data;
  return px ? tone(...([px[0]!, px[1]!, px[2]!].map((v) => (v / 255) ** 1.1) as [number, number, number])) : 0;
}

/** Lettering is ink on a light board and paper on a dark one. Neon carries its own ink around it, so it also reads on a lit wall. */
export function inkSign(m: ArtMaterials["roomSign"]): void {
  const neon = m.blending === THREE.AdditiveBlending;
  if (m.transparent && !neon) return;
  // drawn last (signOrder) and unblended: glass, haze and light beams in front would change the alpha that means "ink"
  Object.assign(m, { blending: THREE.NoBlending, transparent: true, depthWrite: true });
  const board = { value: neon ? 0 : boardTone(m.map) };
  m.onBeforeCompile = (s) => {
    s.uniforms.uBoard = board;
    s.fragmentShader = `uniform float uBoard;\n${s.fragmentShader.replace("#include <opaque_fragment>", neon ? NEON : SIGN)}`;
  };
  m.customProgramCacheKey = () => (neon ? "manga-neon" : "manga-sign");
}

/** A black hole in the ice with a few rings of lamplight on it. */
export function inkWater(m: ArtMaterials["iceHole"]): void {
  m.fragmentShader = m.fragmentShader.replace(
    "#include <fog_linear_fragment>",
    "gl_FragColor = vec4( vec3( step( 0.35, glint + smoothstep( 1.1, 1.5, h ) * ( 1.0 - edge ) ) ), 0.35 );\n#include <fog_linear_fragment>",
  );
}

// a puff is one wavering stroke of the pen, ink with paper beside it, that shortens as the puff fades
const STEAM = `
if ( opacity < 0.01 ) discard;
vec2 q = gl_PointCoord - 0.5;
float off = abs( q.x - 0.06 * sin( q.y * 15.0 ) ), thin = 1.0 - abs( q.y ) / min( 0.48, 0.8 * opacity );
if ( off > 0.028 * thin ) discard;
gl_FragColor = vec4( vec3( step( 0.013 * thin, off ) ), 0.35 );
`;

export function inkMist(m: ArtMaterials["roomMist"]): void {
  m.blending = THREE.NoBlending;
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", STEAM);
  };
  m.customProgramCacheKey = () => "manga-mist";
}

const _c = new THREE.Color();
const _paper = new THREE.Color("#e6bf82");
const lift = (hex: string, k: number) => "#" + _c.set(hex).lerp(_paper, k).getHexString();

/** Walls behind people are light, so dark coats stand out; clubs stay black and their people carry the light. */
export function inkLayout(lay: InteriorLayout): InteriorLayout {
  const club = lay.kind === "club";
  // a lamp that changes with the beat would flip light walls between ink and paper, so lamps burn steadily; the black
  // walls of a club stay black under its slower disco lamps
  const lights = lay.lights.map((l) =>
    l.fx === "strobe" ? { ...l, fx: undefined, i: l.i * 0.4 } : l.fx === "flicker" || (l.fx && !club) ? { ...l, fx: undefined } : l,
  );
  // without this the darker boards of a dark floor fall below the ink limit and print as heavy stripes
  if (club) return { ...lay, lights, rooms: lay.rooms.map((r) => (r.outdoor ? r : { ...r, floor: lift(r.floor, 0.08) })) };
  return {
    ...lay,
    lights,
    rooms: lay.rooms.map((r) => (r.outdoor ? r : { ...r, wall: lift(r.wall, 0.8), floor: lift(r.floor, 0.55) })),
  };
}

/** The tiles stay two near tones and never flash black and white on the beat, so the dancers stand out. */
export function inkDanceFloor(m: THREE.MeshBasicMaterial): void {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <opaque_fragment>",
      `float mangaLit = smoothstep( 0.1, 0.9, max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) );
gl_FragColor = vec4( 1.0, mix( 0.36, 0.5, mangaLit ), 0.0, 0.35 );`,
    );
  };
  m.customProgramCacheKey = () => "manga-dance-floor";
}
