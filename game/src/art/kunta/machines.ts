import * as THREE from "three";
import { BODY, inkLines, patched, redraw } from "./air";
import { repaint, replaced } from "./edit";
import { glsl, INK_GLSL, INKS } from "./inks";

const LAST = "#include <opaque_fragment>";

const GLASS_MARK = 0.42;
const ROUND = "if ( length( gl_PointCoord - 0.5 ) > 0.5 ) discard;\n";

/**
 * The strip reads alpha as "a lamp reaches this" or "this is ground" (patch.ts). A pane adds its own mark to what is behind it:
 * lit stays lit and unlit stays unlit behind two panes, and the ground's 0.96 becomes a plain 1, so the pane gets its line.
 */
const PANE = {
  blending: THREE.CustomBlending,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.ConstantAlphaFactor,
  blendEquationAlpha: THREE.AddEquation,
  blendAlpha: 1.01 - GLASS_MARK,
};

/** A hood has two walls, and two marks added up would fill the sky behind it solid: it keeps the higher one. */
const HOOD = { blending: THREE.CustomBlending, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, blendEquationAlpha: THREE.MaxEquation };

export function drawGlass(m: THREE.Material): void {
  if (m.transparent) Object.assign(m, PANE);
  repaint(
    m,
    "glass",
    LAST,
    (chunk) => `${chunk}
gl_FragColor.rgb = ${glsl(INKS.workBlue)};
#ifndef OPAQUE
  gl_FragColor.a = ${GLASS_MARK};
#endif`,
  );
}

export function drawBubble(m: THREE.MeshLambertMaterial): void {
  Object.assign(m, HOOD);
  m.defines = { ...m.defines, USE_UV: "" };
  repaint(
    m,
    "bubble",
    LAST,
    (chunk) => `${chunk}
gl_FragColor.a = 0.24; // at 0.32 the strip fills the sky behind it solid, and a rider would see no sky
float turned = dot( normalize( normal ), normalize( vViewPosition ) );
float rim = min( vUv.y / max( fwidth( vUv.y ), 1e-5 ), abs( turned ) / max( fwidth( turned ), 1e-5 ) );
if ( rim < 1.5 ) gl_FragColor = vec4( ${glsl(INKS.line)}, 0.9 );`,
  );
}

export function drawSpark(m: THREE.Material): void {
  if ((m as THREE.LineBasicMaterial).isLineBasicMaterial) return inkLines(m, INKS.butter);
  Object.assign(m, { transparent: false, depthWrite: true, blending: THREE.NormalBlending });
  const round = (m as THREE.PointsMaterial).isPointsMaterial ? ROUND : "";
  repaint(
    m,
    "spark",
    LAST,
    () => `${round}float kPeak = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
if ( diffuseColor.a * kPeak < 0.4 ) discard;
gl_FragColor = vec4( pow( diffuseColor.rgb / kPeak, vec3( 0.4545 ) ), 1.0 );`,
  );
}

/** Lamplight adds no colour: it marks where the daytime inks show at night. A pool that only shows from above lies on the ground, which stays ground. */
export function drawLampPool(m: THREE.Material): void {
  const points = (m as THREE.PointsMaterial).isPointsMaterial;
  const mark = !points && m.side === THREE.FrontSide ? 0.96 : 1;
  Object.assign(m, {
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
    blendEquationAlpha: THREE.MaxEquation,
  });
  const round = points ? ROUND : "";
  repaint(
    m,
    "lamp-pool",
    LAST,
    () => `#ifdef USE_MAP
  const float LAMP_EDGE = 0.1;
#else
  const float LAMP_EDGE = 0.02;
#endif
${round}if ( diffuseColor.a * max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) < LAMP_EDGE ) discard;
gl_FragColor = vec4( 0.0, 0.0, 0.0, ${mark.toFixed(2)} );`,
  );
}

const BUBBLES = `
float foamHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float foamRing( vec3 at ) {
  vec3 side = abs( at );
  float px = 1.2 * length( fwidth( at ) );
  vec2 p = 2.0 * ( side.y > max( side.x, side.z ) ? at.xz : side.x > side.z ? at.yz : at.xy );
  vec2 id = floor( p );
  float r = foamHash( id + 2.1 ) < 0.55 ? 0.0 : 0.09 + 0.2 * foamHash( id );
  if ( r == 0.0 ) return 0.0;
  vec2 middle = 0.5 + ( 0.46 - r ) * ( 2.0 * vec2( foamHash( id + 5.3 ), foamHash( id + 9.7 ) ) - 1.0 );
  return ( 1.0 - smoothstep( 0.4, 1.4, abs( length( p - id - middle ) - r ) / px ) ) * ( 1.0 - smoothstep( 0.12, 0.3, px ) );
}`;

/** White heaps on white snow say nothing: foam gets its bubbles drawn. */
export function drawFoam(m: THREE.Material): void {
  repaint(m, "foam", LAST, (chunk) => `${chunk}\ngl_FragColor.rgb = mix( gl_FragColor.rgb, ${glsl(INKS.concrete)}, foamRing( vFoam ) );`);
  const inked = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer) => {
    inked.call(m, sh, renderer);
    sh.vertexShader = `varying vec3 vFoam;\n${replaced(sh.vertexShader, "foam", "#include <begin_vertex>", (v) => `${v}\nvFoam = position;`)}`;
    sh.fragmentShader = `varying vec3 vFoam;\n${BUBBLES}\n${sh.fragmentShader}`;
  };
}

const STAFF = 0.3;

/** A mission is marked like everything else the municipality wants found under snow: with a banded staff, up to its sign. */
export function drawBeacon(m: THREE.ShaderMaterial): void {
  m.side = THREE.FrontSide;
  m.vertexShader = replaced(
    replaced(m.vertexShader, "beacon", "varying float vY;", (v) => `${v} varying float vUp, vTop, vBand;`),
    "beacon",
    "vY = position.y; vec4 mv = modelViewMatrix * vec4(position, 1.0);",
    () => `vY = position.y; vec4 mv = modelViewMatrix * vec4(position * vec3(${STAFF}, 1.0, ${STAFF}), 1.0);
            float wide = length(modelMatrix[0].xyz);
            vUp = position.y * length(modelMatrix[1].xyz);
            vTop = 6.0 + max(0.0, wide - 1.2) * 10.0; // beacons.ts hangs the icon at 6 m + 4% of the distance and widens the beam by 0.4%
            vBand = wide * 1.6;`,
  );
  const fragment = replaced(
    replaced(m.fragmentShader, "beacon", "void main() {", (v) => `varying float vUp, vTop, vBand;\n${INK_GLSL}\n${v}`),
    "beacon",
    "gl_FragColor = vec4(uCol * core * fade * wave * uA, 1.0);",
    () => `if (vUp > vTop || uA < 0.12 || covered()) discard;
            gl_FragColor = vec4(fract(vUp / vBand * 0.5) < 0.5 ? kuntaInk(uCol) : ${glsl(INKS.paper)}, 1.0);`,
  );
  redraw(m, fragment);
}

export function drawBeaconIcon(m: THREE.SpriteMaterial): void {
  patched(m, "kunta-beacon-icon", "#include <opaque_fragment>\nif ( gl_FragColor.a < 0.3 || uHidden > 0.5 && covered() ) discard;\ngl_FragColor.a = 1.0;");
  const onPlate = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer) => {
    onPlate.call(m, sh, renderer);
    sh.fragmentShader = `uniform float uHidden;\n${sh.fragmentShader}`;
    // beacons.ts changes its mind about showing icons through houses with depthFunc, which the plate has no depth to test
    sh.uniforms.uHidden = {
      get value() {
        return m.depthFunc === THREE.AlwaysDepth ? 0 : 1;
      },
    };
  };
}

/** The light a dream leads to is drawn like every other lamp: a butter-coloured disc. */
export function drawGuidingLight(m: THREE.SpriteMaterial): void {
  patched(m, "kunta-guiding-light", BODY(glsl(INKS.butter), "0.26 - length( vMapUv - 0.5 )"));
}

const WOOL = `
vec3 stripWool( vec3 tint ) {
  if ( max( tint.r, tint.g ) - tint.b < 0.12 && tint.r < 0.3 ) return ${glsl(INKS.concrete)};
  return kuntaInk( tint * vec3( 0.8, 0.68, 0.45 ) );
}`;

/** Matted wool is one ink a coat, with a pen line under each row of tufts. Like people, it keeps its daytime colours at night. */
export function drawFleece(m: THREE.Material): void {
  repaint(
    m,
    "fleece",
    LAST,
    (chunk) => `${chunk}
float lockStep = fwidth( vLock );
if ( styleL.w > 0.5 ) {
  if ( vLock > -0.5 ) {
    gl_FragColor.rgb = stripWool( vTint );
    if ( vLock < 0.12 && lockStep < 0.12 ) gl_FragColor.rgb = ${glsl(INKS.line)};
  }
  gl_FragColor.a = 1.0;
}`,
  );
  const inked = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer) => {
    inked.call(m, sh, renderer);
    const varyings = "varying float vLock;\nvarying vec3 vTint;";
    const vertex = replaced(
      sh.vertexShader,
      "fleece",
      "#include <begin_vertex>",
      (v) => `${v}
vLock = lock;
#ifdef USE_INSTANCING_COLOR
  vTint = instanceColor.rgb;
#else
  vTint = vec3( 1.0 );
#endif`,
    );
    sh.vertexShader = `attribute float lock;\n${varyings}\n${vertex}`;
    sh.fragmentShader = `${varyings}\n${replaced(sh.fragmentShader, "fleece", "void main() {", (main) => `${WOOL}\n${main}`)}`;
  };
}
