import * as THREE from "three";
import type { InteriorLayout } from "../../interiors/layoutTypes";

// Everything above the lampshades is ink, whatever the lamps reach below them is bare paper, and every table and counter
// top catches the light. The three tones are light levels (alpha) that mangaPass.ts prints as ink, pen strokes and paper.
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
  if ( lum > 0.09 || top ) a = mix( a, vec3( 1.0, 0.94, 0.72 ), ( floor_ - lum ) / ( 1.0 - lum ) );
  lum = dot( a, vec3( 0.32, 0.53, 0.15 ) );
  float light = lamp * ( abs( up ) < 0.5 ? 1.0 - 0.85 * smoothstep( 1.9, 3.1, y ) : 1.0 ) * smoothstep( 0.1, 0.62, lum );
  float need = mix( 1.1, 0.27, smoothstep( 0.14, 0.6, lum ) );
  float tone = up < -0.5 || light < INK_BELOW ? 0.0 : light < PEN_BELOW ? need + 0.1 : 1.0;
  gl_FragColor = vec4( a * a, 0.4 + 0.6 * tone );
}
`;

export function inkRoom(m: THREE.Material): void {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", ROOM_TONES.replace("INK_BELOW", "0.3").replace("PEN_BELOW", "0.4"));
  };
}

const SIGN = `
#include <opaque_fragment>
{
  float lum = dot( sqrt( gl_FragColor.rgb ), vec3( 0.32, 0.53, 0.15 ) );
  gl_FragColor.rgb = vec3( smoothstep( 0.5, 0.6, lum ) );
}
`;
const NEON = `
#include <opaque_fragment>
gl_FragColor = vec4( vec3( smoothstep( 0.55, 0.75, diffuseColor.a ) ), smoothstep( 0.04, 0.12, diffuseColor.a ) );
`;

/** Lettering: pure paper on pure ink. Neon carries its own ink around it, so it also reads on a lit wall. */
export function inkSign(m: THREE.MeshBasicMaterial | THREE.MeshLambertMaterial): void {
  const neon = m.blending === THREE.AdditiveBlending;
  m.blending = THREE.NormalBlending;
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", neon ? NEON : SIGN);
  };
  m.customProgramCacheKey = () => (neon ? "manga-neon" : "manga-sign");
}

const _c = new THREE.Color();
const _paper = new THREE.Color("#e6bf82");
const lift = (hex: string, k: number) => "#" + _c.set(hex).lerp(_paper, k).getHexString();

export const INK_WATER = `
    float page = step( 0.35, glint + smoothstep( 1.1, 1.5, h ) * ( 1.0 - edge ) );
    gl_FragColor = vec4( vec3( page ), 1.0 );
`;

/** Walls behind people are light, so dark coats stand out; clubs stay black and their people carry the light. */
export function inkLayout(lay: InteriorLayout): InteriorLayout {
  // a flickering or strobing lamp would flip whole walls between ink and paper, so those two burn steadily
  const lights = lay.lights.map((l) => (l.fx === "flicker" ? { ...l, fx: undefined } : l.fx === "strobe" ? { ...l, fx: undefined, i: l.i * 0.4 } : l));
  if (lay.kind === "club") return { ...lay, lights };
  return {
    ...lay,
    lights,
    rooms: lay.rooms.map((r) => (r.outdoor ? r : { ...r, wall: lift(r.wall, 0.8), floor: lift(r.floor, 0.55) })),
  };
}
