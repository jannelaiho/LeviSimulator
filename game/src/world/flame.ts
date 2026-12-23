import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { calmMotion } from "../comfort/motion";
import { weather } from "../render/weather";

const WIDE = 1.7;
const TALL = 1.5;
const LEAN_PER_MS = 0.07;
const LEAN_MOST = 0.7;
const WIND_TAU = 2.5;
const CALM_SPEED = 0.35;
const WRAP_S = 3600;

const clock = { value: 0 };
const wind = { value: new THREE.Vector2() };

/** How a style draws a flame. `code` sets `diffuseColor` from `heat` (0 at the edge, 1 in the core) and `up` (0 at the wood, 1 at the usual tip); `beat` is how many drawings it makes a second. */
export interface FlamePaint {
  key: string;
  code: string;
  beat: number;
}

const GLOWING: FlamePaint = {
  key: "",
  code: "diffuseColor = vec4( mix( vec3( 0.78, 0.17, 0.02 ), vec3( 1.0, 0.62, 0.16 ), smoothstep( 0.1, 0.7, heat ) ), smoothstep( 0.0, 0.12, heat ) );",
  beat: 60,
};

const VERTEX = `
vec3 flameBase = ( modelMatrix * vec4( aExtra.xyz, 1.0 ) ).xyz;
vec2 flameAt = ( transformed - aExtra.xyz ).xy;
vec3 flameRight = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
vec3 flameUp = normalize( vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ] + 1.5, viewMatrix[ 2 ][ 1 ] ) );
float flameR = abs( flameAt.x ) / ${WIDE.toFixed(2)};
vFlameAt = vec2( ( color.r * 2.0 - 1.0 ) * ${WIDE.toFixed(2)}, color.g * ${TALL.toFixed(2)} );
// a wide fire pulses slower than a narrow one: about 1.5 / sqrt( width in metres ) times a second
float flameWide = length( modelMatrix[ 0 ].xyz ), flameTall = length( modelMatrix[ 1 ].xyz );
vFlameKind = vec3( color.b * 10.0 * flameTall / flameWide, aExtra.w * 37.0, 1.5 / sqrt( max( 2.0 * flameR * flameWide, 0.04 ) ) );
vFlameLean = aExtra.w < 0.0 ? 0.0 : clamp( dot( uFlameWind, flameRight.xz ) * ${LEAN_PER_MS}, -${LEAN_MOST}, ${LEAN_MOST} );
vec4 mvPosition = viewMatrix * vec4( flameBase + flameRight * flameAt.x * flameWide + flameUp * flameAt.y * flameTall, 1.0 );
mvPosition.z += 0.15 * flameR * flameWide; // a fire that was fed burns in front of the one it grew from
gl_Position = projectionMatrix * mvPosition;`;

const VARYINGS = "varying vec2 vFlameAt;\nvarying vec3 vFlameKind;\nvarying float vFlameLean;\n";

const FRAGMENT_PARS = `${VARYINGS}uniform float uFlameTime;
float flameHash( vec2 p ) {
  vec3 q = fract( vec3( p.xyx ) * 0.1031 );
  q += dot( q, q.yzx + 33.33 );
  return fract( ( q.x + q.y ) * q.z );
}
float flameNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( flameHash( i ), flameHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( flameHash( i + vec2( 0.0, 1.0 ) ), flameHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
`;

const heat = (beat: number): string => `
float up = vFlameAt.y, tall = vFlameKind.x, seed = vFlameKind.y;
float t = floor( uFlameTime * ${beat.toFixed(1)} + seed ) / ${beat.toFixed(1)} * vFlameKind.z;
float x = vFlameAt.x - clamp( vFlameLean * tall * 0.5, -0.6, 0.6 ) * up * up;
x += ( flameNoise( vec2( seed, up * tall * 0.55 - t * 1.1 ) ) - 0.5 ) * 1.5 * up;
float top = 0.86 + 0.34 * flameNoise( vec2( t * 1.3, seed + 7.0 ) );
float body = mix( 0.7, 1.0, smoothstep( 0.0, 0.22, up ) ) * pow( max( 0.0, 1.0 - up / top ), 0.8 );
float tongues = flameNoise( vec2( x * 2.5 + seed, up * tall * 0.62 - t * 1.5 ) );
float heat = body - abs( x ) + ( tongues - 0.62 ) * 1.6 * smoothstep( 0.04, 0.6, up ) - 1.2 * smoothstep( 0.95, 1.45, up ) - 5.0 * max( 0.0, 0.14 * x * x - up ) - 1.5 * smoothstep( 1.3, 1.65, abs( vFlameAt.x ) );
`;

/**
 * A flame that stands on `y = 0`, always faces the camera and shows no edge from the side. Its colour has four parts because
 * merged meshes have four: with three, the shared material would change shaders between one fire and the next in every frame.
 */
export function flameQuad(r: number, h: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2 * WIDE * r, TALL * h).translate(0, (TALL * h) / 2, 0);
  const tall = Math.min(1, h / r / 10);
  // biome-ignore format: one corner a line
  g.setAttribute("color", new THREE.Float32BufferAttribute([
    0, 1, tall, 1,
    1, 1, tall, 1,
    0, 0, tall, 1,
    1, 0, tall, 1,
  ], 4));
  return g;
}

let shared: THREE.MeshBasicMaterial | null = null;

/** The one material of every fire. Never dispose of it: others still burn with it. */
export function flameMaterial(): THREE.MeshBasicMaterial {
  if (shared) return shared;
  const m = new THREE.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
  const paint = (): FlamePaint => (m.userData.flame as FlamePaint | undefined) ?? GLOWING;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFlameTime = clock;
    sh.uniforms.uFlameWind = wind;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\nattribute vec4 aExtra;\nuniform vec2 uFlameWind;\n${VARYINGS}`)
      .replace("#include <project_vertex>", VERTEX);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_PARS}`)
      .replace("#include <color_fragment>", `${heat(paint().beat)}if ( heat < 0.0 ) discard;\n${paint().code}`);
  };
  m.customProgramCacheKey = () => `flame${paint().key}`;
  artMaterial("flames", m);
  shared = m;
  return m;
}

/** A fire of its own, for a feature that lights, moves or hides it. A `seed` below 0 keeps the wind off it. */
export function flameMesh(r: number, h: number, seed = 0): THREE.Mesh {
  const g = flameQuad(r, h);
  g.setAttribute("aExtra", new THREE.Float32BufferAttribute([0, 0, 0, seed, 0, 0, 0, seed, 0, 0, 0, seed, 0, 0, 0, seed], 4));
  const m = new THREE.Mesh(g, flameMaterial());
  m.renderOrder = 5;
  return m;
}

/** For still pictures: the same time always draws the same flames. */
export function setFlameTime(t: number): void {
  clock.value = t % WRAP_S;
}

export function tickFlames(dt: number): void {
  clock.value = (clock.value + dt * (calmMotion() ? CALM_SPEED : 1)) % WRAP_S;
  const k = 1 - Math.exp(-dt / WIND_TAU);
  wind.value.x += (weather.windX - wind.value.x) * k;
  wind.value.y += (weather.windZ - wind.value.y) * k;
}
