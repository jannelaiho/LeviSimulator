import * as THREE from "three";
import { platesOf } from "./plates";

function repaint(m: THREE.Material, name: string, chunk: string, glsl: (chunk: string) => string): void {
  const today = m.onBeforeCompile;
  const key = `${name} ${m.customProgramCacheKey()}`;
  m.onBeforeCompile = (sh, renderer) => {
    today.call(m, sh, renderer);
    sh.fragmentShader = sh.fragmentShader.replace(chunk, glsl);
  };
  m.customProgramCacheKey = () => key;
}

/**
 * Things that move are lit like people, from the reader's upper left, so they keep a paper side and an ink side from
 * every angle. Paint is printed lighter than it is, so that only black and the blue-black of windows fill in solid.
 */
export const drawThing = (m: THREE.Material): void =>
  repaint(
    m,
    "manga-thing",
    "#include <emissivemap_fragment>",
    (chunk) => `${chunk}
#define MANGA_KEY
#ifndef MANGA_PLATES
${platesOf(1, 3, 0)}#endif
float mangaTone = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
bool mangaGlass = mangaTone < 0.11 && diffuseColor.b > 1.3 * diffuseColor.r;
if ( ! mangaGlass ) diffuseColor.rgb = mix( diffuseColor.rgb, sqrt( diffuseColor.rgb ), 0.75 * smoothstep( 0.03, 0.075, mangaTone ) );
float mangaFloor = 0.0;
{
  // a flat side whose light is right at the point where ink starts would come out speckled: call it lit. Same sums as patch.ts and screen.ts
  float light = 0.16 + dot( normalize( normal ), vec3( -0.58, 0.5, 0.64 ) );
  float need = mix( 1.1, 0.27, smoothstep( 0.14, 0.6, dot( sqrt( clamp( diffuseColor.rgb, 0.0, 1.0 ) ), vec3( 0.32, 0.53, 0.15 ) ) ) );
  if ( abs( light - need ) < 0.05 ) mangaFloor = need + 0.05;
}`,
  );

/** A clear hood is only its rim: ink where it turns away from the reader, nothing in front of the riders. */
export function drawBubble(m: THREE.Material): void {
  Object.assign(m, { transparent: false, depthWrite: true });
  repaint(
    m,
    "manga-bubble",
    "#include <opaque_fragment>",
    () => `if ( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ) > 0.22 ) discard;
gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );`,
  );
}

/** Bare paper with a hard edge. Sparks write depth, because the ink pass draws sky wherever nothing did. */
export function drawSpark(m: THREE.Material): void {
  Object.assign(m, { transparent: false, depthWrite: true, blending: THREE.NormalBlending });
  repaint(
    m,
    "manga-spark",
    "#include <opaque_fragment>",
    () => `${m instanceof THREE.PointsMaterial ? "if ( length( gl_PointCoord - 0.5 ) > 0.5 ) discard;\n" : ""}if ( diffuseColor.a * max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) < 0.4 ) discard;
gl_FragColor = vec4( 1.0, 1.0, 1.0, 0.0 );`,
  );
}

/** A pool of light colours nothing: it only marks what it falls on as lamplit, never as shade on the way there. It stops short of 0, the mark of a lamp itself. */
export function drawLampPool(m: THREE.Material): void {
  Object.assign(m, {
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.OneFactor,
    blendEquationAlpha: THREE.MinEquation,
  });
  repaint(
    m,
    "manga-lamp-pool",
    "#include <opaque_fragment>",
    (chunk) => `${chunk}\nif ( gl_FragColor.a < 0.015 ) discard;\ngl_FragColor.a = 0.05 + 0.21 * smoothstep( 0.12, 0.015, gl_FragColor.a );`,
  );
}

/** Banded like the poles that mark a winter road, so it shows on every paper. */
export function drawBeacon(m: THREE.ShaderMaterial): void {
  Object.assign(m, { transparent: false, depthWrite: true, blending: THREE.NormalBlending });
  m.fragmentShader = m.fragmentShader.replace(
    "gl_FragColor = vec4(uCol * core * fade * wave * uA, 1.0);",
    "if (core * fade * wave * uA < 0.12) discard; gl_FragColor = vec4(vec3(step(0.5, fract(vY * 45.0))), 0.35);",
  );
}

export function drawBeaconIcon(m: THREE.SpriteMaterial): void {
  m.depthWrite = true;
  m.alphaTest = 0.3;
}

/** Animals keep their painted patches. The fur grain would break the ink into specks, so the edge of the shadow grows tufts instead. */
export function drawAnimal(m: THREE.MeshLambertMaterial): void {
  repaint(m, "manga-animal", "diffuseColor.rgb *= furGrain(vCoat);", () => "diffuseColor.rgb = vCoat * sqrt( vCoat );");
  drawThing(m);
  repaint(
    m,
    "manga-tufts",
    "#include <emissivemap_fragment>",
    (chunk) => `${chunk}${platesOf(2, 1, 1)}
vec2 tuft = vec2( vFur.y + vFur.x * 0.6 + 0.35 * vFur.z, vFur.z - vFur.y * 0.45 ) * vec2( 30.0, 5.0 );
vec3 mangaKey = vec3( -0.58, 0.5, 0.64 );
float mangaTuft = ( furNoise( tuft ) - 0.5 ) * ( 1.0 - smoothstep( 0.15, 0.5, fwidth( tuft.x ) ) );
// the lit side of a brown-black coat is the dark tone, not ink, or a leg in front of the body would be lost. Blue-black feathers stay ink
float mangaBrown = step( 1.3 * diffuseColor.b, diffuseColor.r );
diffuseColor.rgb += mangaBrown * smoothstep( 0.45, 0.6, dot( normalize( normal ), mangaKey ) + 0.5 * mangaTuft ) * max( 0.0, 0.036 - dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) );
normal = normalize( normal + mangaKey * mangaTuft * 0.9 );`,
  );
}
