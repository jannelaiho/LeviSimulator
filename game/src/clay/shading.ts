import * as THREE from "three";
import { CLAY, CLAY_STEP } from "./on";
import { clayTexture } from "./texture";

const SAG = `
#ifndef CLAY_STILL
{
  mat4 clM = modelMatrix;
  #ifdef USE_INSTANCING
    clM = clM * instanceMatrix;
  #endif
  vec3 clP = ( clM * vec4( transformed, 1.0 ) ).xyz;
  claySag = 0.16 * sin( clP.x * 0.83 + 1.7 * sin( clP.z * 0.21 ) ) + 0.15 * sin( clP.z * 0.71 + 1.3 * sin( clP.x * 0.17 ) + 2.1 );
  vec3 clN = mat3( clM ) * normal;
  claySag *= 1.0 - smoothstep( 0.93, 0.995, clN.y * inversesqrt( max( dot( clN, clN ), 1e-6 ) ) );
  mvPosition.xyz += claySag * ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
  gl_Position = projectionMatrix * mvPosition;
}
#endif
`;

const PARS = `
uniform sampler2D uClayTex;
uniform vec4 uClayStep;
#ifdef CLAY_FIGURE
#define CLAY_DENT 1.6
#else
#define CLAY_DENT 1.35
#endif
float clayMark = 0.5;
float clayCotton = 0.0;
float clayKnit = 0.0;
float clayLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
vec3 clayTilt( vec3 n, vec3 eye, vec2 uv, vec2 dx, vec2 dy, vec2 slope ) {
  vec3 q0 = dFdx( eye ), q1 = dFdy( eye );
  vec3 a = cross( q1, n ), b = cross( n, q0 );
  vec3 T = a * dx.x + b * dy.x, B = a * dx.y + b * dy.y;
  float det = max( dot( T, T ), dot( B, B ) );
  if ( det <= 0.0 ) return n;
  float s = inversesqrt( det );
  return normalize( n + T * s * slope.x + B * s * slope.y );
}
`;

const SURFACE = `
#ifndef CLAY_OFF
{
  vec3 clEye = - vViewPosition;
  #ifdef CLAY_FIGURE
    vec3 clP = vNpcP * 1.55 + vec3( floor( uClayStep.x * 0.5 ) * 0.37 );
    vec3 clA = abs( vNpcN );
  #else
    vec3 clP = ( cameraPosition + ( vec4( clEye, 0.0 ) * viewMatrix ).xyz ) * 0.21;
    vec3 clA = abs( ( vec4( normal, 0.0 ) * viewMatrix ).xyz );
  #endif
  vec3 clX = dFdx( clP ), clY = dFdy( clP );
  vec2 clUv, clDx, clDy;
  if ( clA.y > clA.x && clA.y > clA.z ) { clUv = clP.xz; clDx = clX.xz; clDy = clY.xz; }
  else if ( clA.x > clA.z ) { clUv = clP.zy; clDx = clX.zy; clDy = clY.zy; }
  else { clUv = clP.xy; clDx = clX.xy; clDy = clY.xy; }
  float clMin = min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) );
  float clMax = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
  #ifdef CLAY_SNOW
    clayCotton = smoothstep( 0.32, 0.46, clMin );
  #elif defined( CLAY_FIGURE )
    clayKnit = step( 0.925, vNpcRough );
  #else
    clayCotton = smoothstep( 0.46, 0.66, clMin ) * ( 1.0 - smoothstep( 0.12, 0.3, clMax - clMin ) );
  #endif
  vec4 clT = textureGrad( uClayTex, clUv, clDx, clDy );
  clayMark = clT.z;
  vec2 clS = clT.xy * 2.0 - 1.0;
  #ifndef CLAY_FIGURE
    vec4 clF = textureGrad( uClayTex, clUv * 3.7 + 0.31, clDx * 3.7, clDy * 3.7 );
    clS = clS * 0.75 + ( clF.xy * 2.0 - 1.0 ) * 0.7;
  #endif
  clS *= ( 1.0 - clayCotton ) * ( 1.0 - clayKnit );
  normal = clayTilt( normal, clEye, clUv, clDx, clDy, clS * CLAY_DENT );
  if ( clayCotton > 0.0 ) {
    #ifdef CLAY_FIGURE
      vec2 clE = vec2( 0.0 );
    #else
      vec2 clC = clUv * 1.6;
      float c0 = textureGrad( uClayTex, clC, clDx * 1.6, clDy * 1.6 ).a;
      float cx = textureGrad( uClayTex, clC + vec2( 0.006, 0.0 ), clDx * 1.6, clDy * 1.6 ).a;
      float cy = textureGrad( uClayTex, clC + vec2( 0.0, 0.006 ), clDx * 1.6, clDy * 1.6 ).a;
      float far = 1.0 - smoothstep( 25.0, 120.0, length( clEye ) );
      vec2 clE = vec2( c0 - cx, c0 - cy ) * 6.8 * clayCotton * ( 0.25 + 0.75 * far );
      normal = clayTilt( normal, clEye, clUv, clDx, clDy, clE );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.8, 0.785, 0.76 ) * mix( 0.7, 1.12, smoothstep( 0.1, 0.8, c0 ) ), clayCotton * 0.75 );
    #endif
  }
  float clL = clayLum( diffuseColor.rgb );
  vec3 clay = max( mix( vec3( clL ), diffuseColor.rgb, 1.28 ), 0.0 );
  clay = clay * 1.12 + 0.012;
  clay *= mix( 0.86, 1.1, clayMark );
  diffuseColor.rgb = mix( clay, diffuseColor.rgb, clayCotton );
  #ifdef CLAY_FIGURE
  if ( clayKnit > 0.5 ) {
    vec2 k = vec2( atan( vNpcP.x, - vNpcP.z ) * 7.0, vNpcP.y * 62.0 );
    float col = fract( k.x ) - 0.5;
    float side = sign( col );
    float row = fract( k.y + abs( col ) * 1.5 );
    float st = 1.0 - pow( abs( row * 2.0 - 1.0 ), 2.0 );
    float groove = smoothstep( 0.0, 0.16, abs( col ) ) * smoothstep( 0.5, 0.38, abs( col ) );
    float kf = 1.0 - smoothstep( 0.35, 0.9, fwidth( k.y ) );
    float yarn = mix( 0.62, st * groove, kf );
    normal = normalize( normal + mat3( viewMatrix ) * vec3( 0.0, ( row - 0.5 ) * 0.9 * kf, 0.0 ) );
    diffuseColor.rgb *= 0.55 + 0.62 * yarn;
  }
  #endif
}
#endif
`;

const FINISH = `
#ifndef CLAY_OFF
{
  float clLit = clamp( clayLum( reflectedLight.directDiffuse ) / max( clayLum( diffuseColor.rgb ), 0.03 ), 0.0, 1.5 );
  float clNV = saturate( dot( normal, normalize( vViewPosition ) ) );
  #if NUM_DIR_LIGHTS > 0
    vec3 clH = normalize( directionalLights[ 0 ].direction + normalize( vViewPosition ) );
    float clNH = saturate( dot( normal, clH ) );
    reflectedLight.directDiffuse += directionalLights[ 0 ].color * clLit * ( pow( clNH, 18.0 ) * 0.05 + pow( clNH, 70.0 ) * 0.07 ) * ( 1.0 - clayCotton ) * ( 1.0 - clayKnit );
  #endif
  #ifdef STANDARD
    reflectedLight.directSpecular = min( reflectedLight.directSpecular, vec3( 0.12 ) ) * ( 1.0 - 0.9 * clayKnit );
  #endif
  float fuzz = max( clayCotton, clayKnit );
  reflectedLight.indirectDiffuse *= 1.0 + fuzz * 0.7 * pow( 1.0 - clNV, 2.0 );
  reflectedLight.directDiffuse *= 1.0 + fuzz * 0.35 * pow( 1.0 - clNV, 2.0 );
  reflectedLight.indirectDiffuse += diffuseColor.rgb * diffuseColor.rgb * clLit * vec3( 0.09, 0.05, 0.035 ) * ( 1.0 - fuzz );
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
  const uniforms = { uClayTex: { value: clayTexture() }, uClayStep: CLAY_STEP };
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
