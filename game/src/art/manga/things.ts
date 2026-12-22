import * as THREE from "three";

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
 * every angle. Paint is printed lighter than it is, so that only what is truly black fills in solid.
 */
export const drawThing = (m: THREE.Material): void =>
  repaint(
    m,
    "manga-thing",
    "#include <emissivemap_fragment>",
    (chunk) => `${chunk}
#define MANGA_KEY
float mangaFloor = 0.0;
diffuseColor.rgb = mix( diffuseColor.rgb, sqrt( diffuseColor.rgb ), 0.75 * smoothstep( 0.03, 0.075, dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) ) );`,
  );

/** Bare paper with a hard edge. Sparks write depth, because the ink pass draws sky wherever nothing did. */
export function drawSpark(m: THREE.Material): void {
  Object.assign(m, { transparent: false, depthWrite: true, blending: THREE.NormalBlending });
  repaint(
    m,
    "manga-spark",
    "#include <opaque_fragment>",
    () => `if ( diffuseColor.a * max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) < 0.4 ) discard;
gl_FragColor = vec4( 1.0, 1.0, 1.0, 0.0 );`,
  );
}

/** A pool of light colours nothing: it only marks what it falls on as lamplit. */
export function drawLampPool(m: THREE.Material): void {
  Object.assign(m, {
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  repaint(m, "manga-lamp-pool", "#include <opaque_fragment>", (chunk) => `${chunk}\ngl_FragColor.a = smoothstep( 0.015, 0.12, gl_FragColor.a );`);
}

export function drawBeacon(m: THREE.ShaderMaterial): void {
  Object.assign(m, { transparent: false, depthWrite: true, blending: THREE.NormalBlending });
  m.fragmentShader = m.fragmentShader.replace(
    "gl_FragColor = vec4(uCol * core * fade * wave * uA, 1.0);",
    "if (core * fade * wave * uA < 0.12) discard; gl_FragColor = vec4(1.0, 1.0, 1.0, 0.0);",
  );
}

export function drawBeaconIcon(m: THREE.SpriteMaterial): void {
  m.depthWrite = true;
  m.alphaTest = 0.3;
}
