import * as THREE from "three";
import { CLAY } from "./on";
import { clayTexture } from "./texture";

const SAG = `
#ifndef CLAY_STILL
{
  mat4 clM = modelMatrix;
  #ifdef USE_INSTANCING
    clM = clM * instanceMatrix;
  #endif
  vec3 clP = ( clM * vec4( transformed, 1.0 ) ).xyz;
  claySag = 0.27 * sin( clP.x * 0.83 + 1.7 * sin( clP.z * 0.21 ) ) + 0.24 * sin( clP.z * 0.71 + 1.3 * sin( clP.x * 0.17 ) + 2.1 );
  vec3 clN = mat3( clM ) * normal;
  claySag *= 1.0 - smoothstep( 0.93, 0.995, clN.y * inversesqrt( max( dot( clN, clN ), 1e-6 ) ) );
  mvPosition.xyz += claySag * ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
  gl_Position = projectionMatrix * mvPosition;
}
#endif
`;

const PARS = `
uniform sampler2D uClayTex;
float clayGloss = 0.0;
float clayLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
vec3 clayTilt( vec3 n, vec3 eye, vec2 dx, vec2 dy, vec2 slope ) {
  vec3 q0 = dFdx( eye ), q1 = dFdy( eye );
  vec3 a = cross( q1, n ), b = cross( n, q0 );
  vec3 T = a * dx.x + b * dy.x, B = a * dx.y + b * dy.y;
  float det = max( dot( T, T ), dot( B, B ) );
  if ( det <= 0.0 ) return n;
  float s = inversesqrt( det );
  return normalize( n + T * s * slope.x + B * s * slope.y );
}
const vec3 BODY = vec3( 0.235, 0.088, 0.042 );
const vec3 TIN = vec3( 0.86, 0.845, 0.785 );
const vec3 ASH = vec3( 0.2, 0.225, 0.19 );
const vec3 COPPER = vec3( 0.028, 0.15, 0.088 );
const vec3 IRON = vec3( 0.017, 0.0105, 0.0085 );
// every colour in the game is dipped in one of four glazes or left as bare clay
vec4 clayDip( vec3 c ) {
  float mx = max( c.r, max( c.g, c.b ) ), mn = min( c.r, min( c.g, c.b ) );
  float L = clayLum( c ), sat = ( mx - mn ) / max( mx, 1e-3 );
  vec3 grey = mix( IRON, ASH * 1.15, smoothstep( 0.03, 0.2, L ) );
  grey = mix( grey, TIN, smoothstep( 0.3, 0.5, L ) );
  float warm = smoothstep( 0.0, 0.12, ( c.r - c.b ) / max( mx, 1e-3 ) ) * step( c.g, c.r ) * smoothstep( 0.012, 0.03, L );
  float green = step( c.r, c.g ) * step( c.b * 1.05, c.g );
  vec3 cool = mix( IRON * 1.6, ASH * ( 0.75 + 0.8 * L ), smoothstep( 0.012, 0.11, L ) );
  vec3 col = mix( cool, COPPER * ( 0.55 + 2.0 * L ), green );
  vec3 bare = mix( BODY * 0.55, mix( BODY * 1.25, vec3( 0.56, 0.31, 0.155 ), smoothstep( 0.12, 0.42, L ) ), smoothstep( 0.02, 0.14, L ) );
  col = mix( col, bare, warm );
  float k = smoothstep( 0.2, 0.42, sat );
  return vec4( mix( grey, col, k ), 1.0 - warm * k );
}
`;

const SURFACE = `
#ifndef CLAY_OFF
{
  vec3 clEye = - vViewPosition;
  vec3 clW = ( vec4( normal, 0.0 ) * viewMatrix ).xyz;
  #ifdef CLAY_FIGURE
    vec3 clP = vNpcP * 1.7;
    vec3 clA = abs( vNpcN );
    vec2 clBend = vec2( 13.0, 60.0 );
  #else
    vec3 clP = ( cameraPosition + ( vec4( clEye, 0.0 ) * viewMatrix ).xyz ) * 0.21;
    vec3 clA = abs( clW );
    vec2 clBend = vec2( 2.2, 9.0 );
  #endif
  vec3 ex = dFdx( clEye ), ey = dFdy( clEye );
  float curve = ( dot( dFdx( normal ), ex ) + dot( dFdy( normal ), ey ) ) / max( dot( ex, ex ) + dot( ey, ey ), 1e-9 );
  vec3 clX = dFdx( clP ), clY = dFdy( clP );
  vec2 clUv, clDx, clDy;
  if ( clA.y > clA.x && clA.y > clA.z ) { clUv = clP.xz; clDx = clX.xz; clDy = clY.xz; }
  else if ( clA.x > clA.z ) { clUv = clP.zy; clDx = clX.zy; clDy = clY.zy; }
  else { clUv = clP.xy; clDx = clX.xy; clDy = clY.xy; }
  vec4 clT = textureGrad( uClayTex, clUv, clDx, clDy );
  float wall = 1.0 - smoothstep( 0.45, 0.8, abs( clW.y ) );
  vec2 rs = vec2( 2.6, 0.32 );
  float run = mix( clT.a, textureGrad( uClayTex, clUv * rs + 0.37, clDx * rs, clDy * rs ).a, wall );
  float near = 1.0 - smoothstep( 14.0, 60.0, length( clEye ) );
  vec4 dip = clayDip( diffuseColor.rgb );
  float white = smoothstep( 0.4, 0.6, clayLum( dip.rgb ) ) * dip.a;
  #ifdef CLAY_SNOW
    white = smoothstep( 0.16, 0.36, clayLum( diffuseColor.rgb ) );
    dip = vec4( mix( mix( BODY * 0.7, ASH, smoothstep( 0.05, 0.16, clayLum( diffuseColor.rgb ) ) ), TIN, white ), 1.0 );
  #endif
  float edge = smoothstep( clBend.x, clBend.y, curve );
  float bareRun = 0.75;
  #ifdef CLAY_FIGURE
    bareRun = mix( 0.75, 0.42, white );
  #endif
  float thin = clamp( edge * 1.25 + smoothstep( 0.5, 0.24, run ) * bareRun * wall + smoothstep( -0.35, -0.95, clW.y ) * 0.7, 0.0, 1.0 );
  thin = smoothstep( 0.42, 0.62, thin + ( clT.a - 0.5 ) * 0.5 );
  vec3 rust = BODY * mix( 0.75, 1.3, clT.a );
  // thin glaze lets the iron through before it breaks
  vec3 glaze = dip.rgb * mix( 0.72, 1.16, smoothstep( 0.28, 0.7, run ) );
  glaze = mix( glaze, glaze * vec3( 0.86, 0.9, 0.84 ), white * smoothstep( 0.55, 0.75, run ) );
  float craze = ( 1.0 - smoothstep( 0.05, 0.34, clT.b ) ) * near * ( 0.25 + 0.75 * smoothstep( 0.42, 0.6, clT.a ) );
  glaze = mix( glaze, rust * 0.9, craze * white * 0.5 );
  vec3 raw = dip.a < 0.5 ? dip.rgb * mix( 0.82, 1.14, clT.a ) : rust;
  float covered = dip.a * ( 1.0 - thin );
  #ifdef CLAY_SNOW
    covered = 1.0;
  #endif
  diffuseColor.rgb = mix( raw, glaze, covered );
  clayGloss = covered;
  vec2 clS = ( clT.xy * 2.0 - 1.0 ) * mix( 1.15, 0.5, covered );
  #ifdef CLAY_FIGURE
    float turn = vNpcP.y * 150.0 + sin( vNpcP.y * 23.0 ) * 2.5;
    normal = normalize( normal + mat3( viewMatrix ) * vec3( 0.0, sin( turn ) * 0.07 * ( 1.0 - smoothstep( 0.6, 1.8, fwidth( turn ) ) ) * ( 1.0 - clA.y ), 0.0 ) );
  #endif
  normal = clayTilt( normal, clEye, clDx, clDy, clS );
}
#endif
`;

const FINISH = `
#ifndef CLAY_OFF
{
  vec3 clV = normalize( vViewPosition );
  float clNV = saturate( dot( normal, clV ) );
  vec3 clAlb = max( diffuseColor.rgb, vec3( 0.01 ) );
  vec3 amb = reflectedLight.indirectDiffuse / clAlb, lit = reflectedLight.directDiffuse / clAlb;
  float F = 0.045 + 0.62 * pow( 1.0 - clNV, 5.0 );
  vec3 R = ( vec4( reflect( - clV, normal ), 0.0 ) * viewMatrix ).xyz;
  // the reflection of a long north window over the bench
  float pane = smoothstep( 0.2, 0.55, R.y ) * ( 1.0 - smoothstep( 0.7, 0.95, R.y ) ) * smoothstep( -0.45, -0.1, R.x );
  float soft = smoothstep( -0.1, 0.7, R.y ) * 0.55;
  #ifdef CLAY_SNOW
    pane *= 0.12;
    F *= 0.5;
  #endif
  #ifdef CLAY_FIGURE
    reflectedLight.indirectDiffuse *= 1.35;
  #endif
  vec3 shine = amb * F * ( soft + pane * 3.2 );
  #if NUM_DIR_LIGHTS > 0
    vec3 clH = normalize( directionalLights[ 0 ].direction + clV );
    shine += min( lit, vec3( 2.0 ) ) * pow( saturate( dot( normal, clH ) ), 180.0 ) * 0.9;
  #endif
  #ifdef STANDARD
    reflectedLight.directSpecular = min( reflectedLight.directSpecular, vec3( 0.1 ) );
  #endif
  reflectedLight.directDiffuse += shine * clayGloss;
}
#endif
`;

export function installClay(): void {
  if (!CLAY) return;
  const C = THREE.ShaderChunk as Record<string, string>;
  C.clay_pars = PARS;
  C.clay_surface = SURFACE;
  C.clay_finish = FINISH;
  C.clay_sag = SAG;
  C.worldpos_vertex = C.worldpos_vertex.replace(
    "worldPosition = modelMatrix * worldPosition;",
    "worldPosition = modelMatrix * worldPosition;\n#ifdef CLAY_SAGS\nworldPosition.y += claySag;\n#endif",
  );
  const uniforms = { uClayTex: { value: clayTexture() } };
  for (const id of ["lambert", "phong", "physical", "standard"]) {
    const lib = THREE.ShaderLib[id];
    if (!lib) continue;
    lib.vertexShader =
      "#define CLAY_SAGS\nfloat claySag = 0.0;\n" + lib.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n#include <clay_sag>");
    lib.fragmentShader = lib.fragmentShader
      .replace("#include <lights_pars_begin>", "#include <lights_pars_begin>\n#include <clay_pars>")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n#include <clay_surface>")
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n#include <clay_finish>");
    Object.assign(lib.uniforms, uniforms);
  }
  const depth = THREE.ShaderLib.depth;
  depth.vertexShader = "float claySag = 0.0;\n" + depth.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n#include <clay_sag>");
}
installClay();
