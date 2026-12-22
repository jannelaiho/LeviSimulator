import * as THREE from "three";
import { repaint, replaced } from "./edit";
import { glsl, INK_GLSL, INKS } from "./inks";

const LAST = "#include <opaque_fragment>";

/** The strip reads alpha as "a lamp reaches this", so what is seen through must not lower it. Over bare sky it is 0, which hides the pane. */
const keepMark = { blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, blendEquationAlpha: THREE.MaxEquation };

export function drawGlass(m: THREE.Material): void {
  if (m.transparent) Object.assign(m, { blending: THREE.CustomBlending, ...keepMark });
  repaint(
    m,
    "glass",
    LAST,
    (chunk) => `${chunk}
gl_FragColor.rgb = ${glsl(INKS.workBlue)};
#ifndef OPAQUE
  gl_FragColor.a = 0.42;
#endif`,
  );
}

export function drawBubble(m: THREE.MeshLambertMaterial): void {
  Object.assign(m, { blending: THREE.CustomBlending, ...keepMark });
  repaint(m, "bubble", LAST, (chunk) => `${chunk}\ngl_FragColor.a = 0.24; // at 0.32 the strip fills the sky behind it solid, and a rider would see no sky`);
}

export function drawSpark(m: THREE.Material): void {
  Object.assign(m, { transparent: false, depthWrite: true, blending: THREE.NormalBlending });
  repaint(
    m,
    "spark",
    LAST,
    () => `float kPeak = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
if ( diffuseColor.a * kPeak < 0.4 ) discard;
gl_FragColor = vec4( pow( diffuseColor.rgb / kPeak, vec3( 0.4545 ) ), 1.0 );`,
  );
}

/** Lamplight adds no colour: it marks where the daytime inks show at night. */
export function drawLampPool(m: THREE.Material): void {
  Object.assign(m, {
    blending: THREE.CustomBlending,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
    blendEquationAlpha: THREE.MaxEquation,
  });
  const round = (m as THREE.PointsMaterial).isPointsMaterial ? "if ( length( gl_PointCoord - 0.5 ) > 0.5 ) discard;\n" : "";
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
gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );`,
  );
}

const STAFF = 0.3;

/** A mission is marked like everything else the municipality wants found under snow: with a banded staff, up to its sign. */
export function drawBeacon(m: THREE.ShaderMaterial): void {
  Object.assign(m, { transparent: false, depthWrite: true, blending: THREE.NormalBlending });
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
  m.fragmentShader = replaced(
    replaced(m.fragmentShader, "beacon", "void main() {", (v) => `varying float vUp, vTop, vBand;\n${INK_GLSL}\n${v}`),
    "beacon",
    "gl_FragColor = vec4(uCol * core * fade * wave * uA, 1.0);",
    () => `if (vUp > vTop || uA < 0.12) discard;
            gl_FragColor = vec4(fract(vUp / vBand * 0.5) < 0.5 ? kuntaInk(uCol) : ${glsl(INKS.paper)}, 1.0);`,
  );
}

export function drawBeaconIcon(m: THREE.SpriteMaterial): void {
  m.depthWrite = true;
  m.alphaTest = 0.3;
}
