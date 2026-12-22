import * as THREE from "three";
import "../atmosphere";
import "../style";

export const RETRO = import.meta.env?.VITE_RETRO === "1" || (typeof location !== "undefined" && new URLSearchParams(location.search).has("retro"));

const LINES = 225;
export const RETRO_VIEW = 165;

export function retroPixelRatio(): number {
  return 1 / Math.max(1, Math.round(innerHeight / LINES));
}

export const RETRO_OUT = `
{
  vec3 rc = clamp( gl_FragColor.rgb, 0.0, 1.0 );
  float rl = dot( rc, vec3( 0.299, 0.587, 0.114 ) );
  rc = clamp( mix( vec3( rl ), rc, 1.28 ), 0.0, 1.0 );
  ivec2 rp = ivec2( gl_FragCoord.xy ) & 3;
  int rx = rp.x ^ rp.y;
  float rb = float( ( ( rx & 1 ) << 3 ) | ( ( rp.y & 1 ) << 2 ) | ( rx & 2 ) | ( ( rp.y & 2 ) >> 1 ) ) / 16.0 + 0.03125;
  gl_FragColor.rgb = floor( rc * 15.0 + rb ) / 15.0;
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
  float k = 1.0 + grain * 0.24;
  float tl = 1.0;
  if ( lo > 0.42 ) {
    k = 1.0 - 0.16 * step( 0.8, rHash( vec3( tx, 3.0 ) ) );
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
