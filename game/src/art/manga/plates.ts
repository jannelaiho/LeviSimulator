import * as THREE from "three";
import type { Stock } from "./stocks";

/** Prototype: the ways of printing the manga look in colour. 0 is today's one ink. Switch with `?ink=` or `__ink.way`. */
export const WAYS = ["one", "red", "label", "warm"] as const;
export const INK_WAY = { way: Math.max(0, WAYS.indexOf(new URLSearchParams(globalThis.location?.search).get("ink") as never)) };
(globalThis as { __ink?: typeof INK_WAY }).__ink = INK_WAY;

const rgb = (hex: number) => new THREE.Vector3(((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255);
const stock = (paper: number, tone: number, ink: number): Stock => ({ paper: rgb(paper), tone: rgb(tone), ink: rgb(ink) });

/** Three colour plates a way, each as what it prints in the light and in the shade. */
interface Way {
  day: Stock;
  night: Stock;
  room: Stock;
  lit: [number, number, number];
  shade: [number, number, number];
}
const SETS: (Way | null)[] = [
  null,
  {
    day: stock(0xe9e4d8, 0xaeaca6, 0x211f21),
    night: stock(0xe9e1cf, 0x5d6066, 0x17171b),
    room: stock(0xe9e2d4, 0xa8a199, 0x231f20),
    lit: [0xd9553f, 0xeec0ab, 0xe9e4d8],
    shade: [0xa93327, 0xd08c78, 0xaeaca6],
  },
  {
    day: stock(0xece3cc, 0xb3b7ab, 0x1d2a2e),
    night: stock(0xeee2c0, 0x4c6a70, 0x10222a),
    room: stock(0xece1c6, 0xa9a894, 0x1c282b),
    lit: [0xe0ab35, 0x7ea5a2, 0xaaa567],
    shade: [0xb57d1f, 0x42706f, 0x6d6d3a],
  },
  {
    day: stock(0xe6e6e2, 0xa7adb3, 0x202329),
    night: stock(0xdfe1e0, 0x5b6470, 0x15181f),
    room: stock(0xe4e2dc, 0x9da0a3, 0x211f22),
    lit: [0xefc7a4, 0xefc7a4, 0xefc7a4],
    shade: [0xc58f6c, 0xc58f6c, 0xc58f6c],
  },
];
const PLATES = SETS.map((s) => s && { ...s, lit: s.lit.map(rgb), shade: s.shade.map(rgb) });
const _page = stock(0, 0, 0);

export const plateUniforms = () => ({
  uWay: { value: 0 },
  uLit: { value: [rgb(0), rgb(0), rgb(0)] },
  uShade: { value: [rgb(0), rgb(0), rgb(0)] },
});

/** The paper and ink of this way, or today's when it has none. */
export function setPlates(u: Record<string, THREE.IUniform>, today: Stock, night: number, outdoor: boolean): Stock {
  const p = PLATES[INK_WAY.way];
  u.uWay!.value = INK_WAY.way;
  if (!p) return today;
  u.uLit!.value = p.lit;
  u.uShade!.value = p.shade;
  if (!outdoor) return p.room;
  const k = THREE.MathUtils.smoothstep(night, 0.25, 0.75);
  for (const c of ["paper", "tone", "ink"] as const) _page[c].copy(p.day[c]).lerp(p.night[c], k);
  return _page;
}

/** In a material: which plate it prints on in each way (red, label, warm); 0 is none. */
export const platesOf = (red: string | number, label: string | number, warm: string | number): string =>
  `\n#define MANGA_PLATES\nvec3 mangaPlates = vec3(${[red, label, warm].map((v) => (typeof v === "number" ? v.toFixed(1) : v)).join(", ")});\n`;

/** Gives a material that had no drawing of its own a plate. */
export const onPlate = (label: number) => (m: THREE.Material) => {
  const today = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    today.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", (c) => `${c}${platesOf(0, label, 0)}`);
  };
  m.customProgramCacheKey = () => `${key}-plate${label}`;
};

/** A material can only hand over a colour, so the plate travels as its hue while its brightness stays what the ink pass reads. */
export const PACK = `
if ( styleL.w > 1.5 && pGlow <= 0.55 ) {
  float pWay = styleL.w - 1.0, plate = 0.0;
  vec3 pA = sqrt( clamp( gl_FragColor.rgb, 0.0, 1.0 ) );
  float pL = dot( pA, vec3( 0.32, 0.53, 0.15 ) );
  #ifdef MANGA_PLATES
    plate = pWay < 1.5 ? mangaPlates.x : pWay < 2.5 ? mangaPlates.y : mangaPlates.z;
    #ifndef MANGA_PERSON
      if ( pL > 0.72 && max( pA.r, max( pA.g, pA.b ) ) - min( pA.r, min( pA.g, pA.b ) ) < 0.2 ) plate = 0.0;
    #endif
  #endif
  vec3 pD = plate < 0.5 ? vec3( 1.0 ) : plate < 1.5 ? vec3( 1.5, 0.76, 0.76 ) : plate < 2.5 ? vec3( 0.78, 1.23, 0.78 ) : vec3( 0.85, 0.85, 1.9 );
  pL = min( pL, plate < 0.5 ? 0.98 : plate < 1.5 ? 0.64 : plate < 2.5 ? 0.78 : 0.5 );
  gl_FragColor.rgb = pow( pL * pD, vec3( 2.0 ) );
}
`;

/** In the ink pass: the plates a pixel prints on, one per channel. */
export const UNPACK = `
vec3 plateAt( vec4 g, bool sky, float ink ) {
  if ( uWay < 0.5 || sky || g.a < 0.02 && g.a > 0.0 ) return vec3( 0.0 );
  bool self = abs( g.a - 0.35 ) < 0.012;
  float dusk = uNight * uOutdoor;
  float lamp = g.a < 0.33 ? 1.0 : 0.0;
  if ( self && g.r < 0.02 && g.g < 0.5 ) return uWay < 1.5 ? vec3( 1.0, 0.0, 0.0 ) : vec3( 0.0 );
  // lamplight is yellow on the label and warm on the page
  if ( uWay > 1.5 && ( dusk > 0.5 || uOutdoor < 0.5 ) && lamp > 0.5 && ink < 0.1 ) return vec3( 1.0, 0.0, 0.0 );
  if ( self || g.a < 0.02 ) return uWay > 1.5 && dusk > 0.5 && self && ink < 0.15 ? vec3( 1.0, 0.0, 0.0 ) : vec3( 0.0 );
  vec3 a = sqrt( clamp( g.rgb, 0.0, 1.0 ) );
  float hi = max( a.r, max( a.g, a.b ) ), lo = min( a.r, min( a.g, a.b ) );
  if ( hi < 0.12 || hi - lo < 0.2 * hi || lamp > 0.5 && hi > 0.985 ) return vec3( 0.0 );
  return a.r >= hi ? vec3( 1.0, 0.0, 0.0 ) : a.g >= hi ? vec3( 0.0, 1.0, 0.0 ) : vec3( 0.0, 0.0, 1.0 );
}
`;
