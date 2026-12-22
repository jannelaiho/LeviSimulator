import * as THREE from "three";
import "../atmosphere";
import "../style";

export const RETRO = import.meta.env?.VITE_RETRO === "1" || (typeof location !== "undefined" && new URLSearchParams(location.search).has("retro"));

const LINES = 300;
export const RETRO_VIEW = 165;

export function retroPixelRatio(): number {
  return 1 / Math.max(1, Math.round(innerHeight / LINES));
}

const PALETTE = [
  "#07090f",
  "#0e1420",
  "#182233",
  "#263447",
  "#3a4a5a",
  "#566870",
  "#7c8c8c",
  "#a9b4ab",
  "#1d0f0a",
  "#3b1d0c",
  "#6a340f",
  "#a5560f",
  "#e08a1c",
  "#ffc456",
  "#fff0b8",
  "#12302a",
  "#1f5a45",
  "#58a06c",
  "#5a1418",
  "#b3281f",
  "#4a4238",
  "#7b6f5e",
  "#c8d430",
  "#1f3f74",
];
const glslColour = (hex: string): string => `vec3(${[1, 3, 5].map((i) => (Number.parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(4)).join(", ")})`;

export const RETRO_OUT = `
{
  const vec3 pal[${PALETTE.length}] = vec3[${PALETTE.length}](${PALETTE.map(glslColour).join(", ")});
  vec3 rc = clamp( gl_FragColor.rgb, 0.0, 1.0 );
  vec3 best = pal[0];
  float bd = 1e9;
  for ( int i = 0; i < ${PALETTE.length}; i ++ ) {
    vec3 e = ( pal[i] - rc ) * vec3( 1.1, 1.5, 0.85 );
    float dd = dot( e, e );
    if ( dd < bd ) { bd = dd; best = pal[i]; }
  }
  gl_FragColor.rgb = best;
}
`;

export const RETRO_FNS = `
float rHash( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
`;

const PAINT = `
#if defined( USE_FOG ) && ! defined( RETRO_SKIP ) && ! defined( USE_MAP ) && ( defined( LAMBERT ) || defined( STANDARD ) || defined( PHONG ) )
{
  vec3 rn = abs( cross( dFdx( vRetroP ), dFdy( vRetroP ) ) );
  vec2 ruv = rn.y > max( rn.x, rn.z ) ? vRetroP.xz : rn.x > rn.z ? vRetroP.zy : vRetroP.xy;
  float upright = rn.y > max( rn.x, rn.z ) ? 0.0 : 1.0;
  float rt = 0.0625 * exp2( floor( log2( max( vFogDepth / 11.0, 1.0 ) ) ) );
  vec2 tx = floor( ruv / rt + 0.01 );
  float grain = floor( rHash( vec3( tx, 7.0 ) ) * 4.0 ) / 3.0 - 0.5;
  vec3 dc = diffuseColor.rgb;
  float hi = max( dc.r, max( dc.g, dc.b ) ), lo = min( dc.r, min( dc.g, dc.b ) );
  float k = 1.0 + grain * 0.06;
  float tl = 1.0;
  if ( lo > 0.42 ) {
    k = 1.0 - 0.05 * step( 0.8, rHash( vec3( tx, 3.0 ) ) );
  } else if ( dc.r > dc.b * 1.35 && upright > 0.5 ) {
    float row = floor( ruv.y / 0.375 + 0.01 );
    float seam = step( ruv.y / 0.375 + 0.01 - row, rt / 0.375 );
    float blk = floor( ruv.x / 1.5 + rHash( vec3( row, 1.0, 5.0 ) ) );
    float but = step( fract( ruv.x / 1.5 + rHash( vec3( row, 1.0, 5.0 ) ) ), rt / 1.5 );
    tl = 0.78 + 0.4 * floor( rHash( vec3( blk, row, 2.0 ) ) * 4.0 ) / 3.0;
    k *= tl * ( 1.0 - 0.45 * max( seam, but * 0.8 ) * step( rt, 0.26 ) );
  } else if ( upright > 0.5 ) {
    float row = floor( ruv.y / 0.5 + 0.01 );
    float seam = step( ruv.y / 0.5 + 0.01 - row, rt / 0.5 );
    float shift = mod( row, 2.0 ) * 0.5;
    float but = step( fract( ruv.x + shift ), rt );
    k *= 1.0 - 0.24 * max( seam, but ) * step( rt, 0.26 );
  }
  diffuseColor.rgb *= k;
}
#endif
`;

const FLAT = `
#if defined( LAMBERT ) || defined( STANDARD ) || defined( PHONG )
  normal = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
  nonPerturbedNormal = normal;
#endif
`;

const SNAP = `
  if ( gl_Position.w > 0.35 ) {
    gl_Position.xy = floor( gl_Position.xy / gl_Position.w * vec2( RETRO_W, RETRO_H ) + 0.5 ) / vec2( RETRO_W, RETRO_H ) * gl_Position.w;
  }
`;

if (RETRO) {
  const C = THREE.ShaderChunk as Record<string, string>;
  C.fog_pars_vertex += `
#ifdef USE_FOG
  varying vec3 vRetroP;
#endif
`;
  C.fog_vertex += `
#ifdef USE_FOG
  {
    mat4 rm = modelMatrix;
    #ifdef USE_INSTANCING
      rm = rm * instanceMatrix;
    #endif
    vRetroP = position * vec3( length( rm[0].xyz ), length( rm[1].xyz ), length( rm[2].xyz ) );
  }
#endif
`;
  C.project_vertex += SNAP;
  C.fog_pars_fragment += `
#ifdef USE_FOG
  varying vec3 vRetroP;
  ${RETRO_FNS}
#endif
`;
  C.fog_fragment = `
#ifdef USE_FOG
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, clamp( ( vFogDepth - fogNear ) / ( fogFar - fogNear ), 0.0, 1.0 ) );
#endif
`;
  C.color_fragment += PAINT;
  C.normal_fragment_begin += FLAT;
  C.dithering_fragment += RETRO_OUT;
  C.map_fragment = `
#ifdef USE_MAP
  vec2 rts = vec2( textureSize( map, 0 ) );
  rts = rts / max( 1.0, floor( max( rts.x, rts.y ) / 256.0 ) );
  vec2 rmu = ( floor( vMapUv * rts ) + 0.5 ) / rts;
  vec4 sampledDiffuseColor = textureGrad( map, rmu, dFdx( vMapUv ), dFdy( vMapUv ) );
  diffuseColor *= sampledDiffuseColor;
#endif
`;
  const w = Math.floor(innerWidth * retroPixelRatio()) / 2;
  const h = Math.floor(innerHeight * retroPixelRatio()) / 2;
  C.project_vertex = C.project_vertex.replaceAll("RETRO_W", w.toFixed(1)).replaceAll("RETRO_H", h.toFixed(1));
}
