import * as THREE from "three";
import { flatSparks } from "../burst";
import type { ArtSkyFrame, ArtStyle } from "../hooks";
import type { FlamePaint } from "../../world/flame";
import { eventStrength } from "../northernLights";
import { AIR } from "./hour";
import { glsl, INKS } from "./inks";

const LAYER = 9;
const LOOK_AGAIN_S = 1;

const loose = new WeakSet<THREE.Material>();
/** Shared by everything in the air. */
const PLATE = {
  tGround: { value: null as THREE.Texture | null },
  tPicture: { value: null as THREE.Texture | null },
  uPlate: { value: new THREE.Vector2(1, 1) },
  uReach: { value: 0 },
  uDark: { value: 0 },
  uClip: { value: new THREE.Vector2(0.1, 1000) },
  uFall: { value: new THREE.Vector2() },
};

/** Half of what the soft puff fills: a solid one that size hides whoever fell into the snow. */
const PUFF_R = "0.22";
/** How many times further than a house a rocket is seen through falling snow. */
const ROCKET_SEEN = "3.5";
const FLAKE_ON_PAPER = "#aebabf";

const PARS = `
uniform sampler2D tGround, tPicture;
uniform vec2 uPlate, uClip;
uniform float uReach, uDark;
bool covered() { return gl_FragCoord.z > texture2D( tGround, gl_FragCoord.xy / uPlate ).r; }
void behind( float reach ) { if ( uReach / gl_FragCoord.w > reach || covered() ) discard; }
vec3 atNight( vec3 ink ) { return ink * mix( vec3( 1.0 ), vec3( 0.60, 0.70, 0.78 ), uDark ); }
// what a lamp lights behind a flake, it lights the flake too
vec3 lampLit( vec3 ink ) { return mix( atNight( ink ), ink, smoothstep( 0.8, 0.88, texture2D( tPicture, gl_FragCoord.xy / uPlate ).a ) ); }
// on paper a white flake would not be seen, so there it is printed grey
vec3 flakeInk() {
  vec2 at = gl_FragCoord.xy / uPlate;
  vec4 under = texture2D( tPicture, at );
  float away = uClip.x * uClip.y / ( uClip.y - ( uClip.y - uClip.x ) * texture2D( tGround, at ).r );
  float lit = smoothstep( 0.8, 0.88, under.a );
  float white = smoothstep( 0.72, 0.8, min( under.r, min( under.g, under.b ) ) ) * ( 1.0 - smoothstep( 0.25, 0.32, away * uReach ) ) * max( 1.0 - uDark, lit );
  return mix( lampLit( ${glsl(INKS.paper)} ), ${glsl(FLAKE_ON_PAPER)}, white );
}
float inside( float edge ) { float w = max( fwidth( edge ), 1e-4 ); return smoothstep( -0.7 * w, 0.7 * w, edge ); }
`;

/** A body in the air is one flat ink; the pen goes round all of them together, so blobs that touch become one puff. */
export const BODY = (ink: string, edge: string) => `gl_FragColor = vec4( ${ink}, inside( ${edge} ) );`;
/** Half strength tells the line pass that this ink gets no pen line. */
const FLECK = (ink: string, edge: string) => `float fleck = 0.5 * inside( ${edge} ); gl_FragColor = vec4( ${ink} * fleck, fleck );`;
const PAPER = `lampLit( ${glsl(INKS.paper)} )`;
const DRIFT = `mix( ${glsl(INKS.slush)}, atNight( ${glsl(INKS.paper)} ), uDark )`;

function swap(text: string, from: string | RegExp, to: string): string {
  const next = text.replace(from, () => to);
  if (next === text) throw new Error("kunta: a shader of something in the air changed");
  return next;
}

/** Hidden from the game's own picture: `Air` draws it on a plate of its own, after the lines are known. */
function lift(m: THREE.Material): void {
  loose.add(m);
  m.visible = false;
  m.depthTest = false;
  m.blending = THREE.NormalBlending;
}

function asFleck(m: THREE.Material): void {
  m.blending = THREE.CustomBlending;
  m.blendEquation = m.blendEquationAlpha = THREE.MaxEquation;
  m.blendSrc = m.blendDst = THREE.OneFactor;
}

export function redraw(m: THREE.ShaderMaterial, fragment: string): void {
  lift(m);
  Object.assign(m.uniforms, PLATE);
  m.fragmentShader = swap(fragment, "void main() {", `${PARS}\nvoid main() {`);
}

/** Keeps today's shape and replaces the last line, which writes the colour. */
const lastLine = (m: THREE.ShaderMaterial, code: string) => redraw(m, swap(m.fragmentShader, /gl_FragColor = [^;]*;[\s\S]*$/, `${code}\n}`));

function flakes(m: THREE.ShaderMaterial, size: string): void {
  m.vertexShader = m.vertexShader.replaceAll("uSnowStyle", "uFall");
  m.vertexShader = swap(swap(m.vertexShader, /gl_PointSize = [^;]*;/, size), "void main() {", "varying float vSeed;\nvoid main() {\nvSeed = seed;");
  const blown = m.vertexShader.includes("vFlakeAxis");
  redraw(
    m,
    `varying float vA, vSeed;
    ${blown ? "varying vec2 vFlakeAxis;\nvarying float vStretch;" : ""}
    void main() {
      behind( 9.0 );
      vec2 c = gl_PointCoord - 0.5;
      ${blown ? "c = vec2( dot( c, vec2( -vFlakeAxis.y, vFlakeAxis.x ) ) * vStretch, dot( c, vFlakeAxis ) );" : ""}
      ${FLECK("flakeInk()", "0.4 + 0.05 * sin( atan( c.y, c.x ) * 3.0 + vSeed * 40.0 ) - length( c )")}
    }`,
  );
  asFleck(m);
}

/** The show's colours and the ink each is printed in; between two of them the nearer one wins. */
const SPARK_INKS: [string, string][] = [
  ["1.0, 1.0, 1.0", INKS.paper],
  ["1.0, 0.65, 0.23", INKS.ochre],
  ["1.0, 0.45, 0.08", INKS.rust],
  ["1.0, 0.12, 0.08", INKS.rust],
  ["0.25, 1.0, 0.3", INKS.corridor],
  ["0.22, 0.42, 1.0", INKS.workBlue],
  ["0.78, 0.3, 1.0", INKS.putty],
];
const SPARK_INK = `
vec3 sparkInk( vec3 hue ) {
  vec3 pick = vec3( 1.0 );
  float best = 9.0, d;
  ${SPARK_INKS.map(([hue, ink]) => `d = distance( hue, vec3( ${hue} ) ); if ( d < best ) { best = d; pick = ${glsl(ink)}; }`).join("\n  ")}
  return pick;
}
`;

/** Far off the pen is thicker than the puffs it goes round, and a cannon's spray would be a black scribble on the slope. */
const PEN_TOO_THICK = "smoothstep( 70.0, 150.0, 1.0 / gl_FragCoord.w )";

const puff = (worn: string) => `
    varying float vA;
    void main() {
      behind( 0.7 );
      vec2 c = gl_PointCoord - 0.5;
      ${BODY(PAPER, `0.44 * ${worn} - length( c )`)}
    }`;

export const patched = (m: THREE.Material, key: string, code: string, pars = "") => {
  lift(m);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, PLATE);
    sh.fragmentShader = swap(swap(sh.fragmentShader, "#include <opaque_fragment>", code), "void main() {", `${PARS}${pars}\nvoid main() {`);
  };
  m.customProgramCacheKey = () => key;
};

/** Thin lines of light in the air, printed in one ink with no pen line round them. */
export function inkLines(m: THREE.Material, ink: string): void {
  patched(m, "kunta-lines", `behind( 0.7 );\ngl_FragColor = vec4( ${glsl(ink)} * 0.5, 0.5 );`);
  asFleck(m);
}

let eventAurora: THREE.IUniform = { value: 0 };
let whiteout = { opacity: 0 };
export const hide = (m: THREE.Material): void => void (m.visible = false);

export function readSky(sky: ArtSkyFrame): void {
  const smooth = THREE.MathUtils.smoothstep;
  const drifting = smooth(sky.snow, 0.6, 1) * smooth(sky.wind, 3.5, 11);
  AIR.hours = sky.hours;
  AIR.cloud = sky.cloud;
  AIR.snow = sky.snow;
  AIR.storm = Math.max(sky.blizzard, 0.86 * drifting, Math.min(1, whiteout.opacity * 3));
  AIR.aurora = sky.aurora;
  AIR.auroraEvent = eventStrength(eventAurora.value);
  AIR.wind = sky.wind;
  const { toMoon, toSun, moonUp } = sky.heavens;
  AIR.moon.set(toMoon.x, toMoon.y, toMoon.z, moonUp);
  AIR.moonSun.copy(toSun);
  AIR.turn.setFromMatrix4(sky.heavens.turn);
  // the strongest live wind reaches 0.65: a real gale is a storm
  AIR.whiteout = smooth(drifting, 0.7, 0.95) * (1 - sky.blizzard);
  PLATE.uFall.value.set(sky.snow, AIR.storm * (1 - 0.5 * AIR.whiteout));
}

const ink = (hex: string): string => `pow( ${glsl(hex)}, vec3( 2.2 ) )`;
/** Two flat inks, redrawn seven times a second: calm enough beside the still strip. */
const PRINTED_FLAME: FlamePaint = {
  key: "-kunta",
  beat: 7,
  code: `diffuseColor = vec4( heat > 0.34 + 0.5 * up ? ${ink(INKS.butter)} : ${ink(INKS.rust)}, 1.0 );`,
};

export const inTheAir = {
  flames(m) {
    m.userData.flame = PRINTED_FLAME;
    Object.assign(m, { transparent: false, depthWrite: true, blending: THREE.NormalBlending });
  },
  snowfall: (m) =>
    flakes(
      m,
      `vStretch *= 1.0 + 3.0 * uFall.y;
          gl_PointSize = vA < 0.12 ? 0.0 : min( max( flakeSize * 1.6 * vStretch, uScale * ( 0.008 + 0.008 * seed * seed ) * mix( 1.0 + 0.2 * uFall.x, vStretch * 0.45, uFall.y ) ), uScale * mix( 0.032, 0.085, uFall.y ) );`,
    ),
  snowfallNear: (m) =>
    flakes(m, "gl_PointSize = d < 0.9 || seed > uAmt ? 0.0 : clamp( uScale * ( 0.02 + seed * 0.025 ) / max( d, 0.3 ), 1.0, uScale * 0.035 );"),
  // far off the houses are paler than the pen, and their smoke would hang over the roofs as loose white blobs
  smoke: (m) =>
    lastLine(
      m,
      `behind( 0.7 );\n${BODY(`atNight( ${glsl(INKS.paper)} )`, "min( a * vA, 1.0 ) - 0.22 - 0.8 * smoothstep( 90.0, 200.0, 1.0 / gl_FragCoord.w )")}`,
    ),
  cannonSpray: (m) => redraw(m, puff(`( smoothstep( 0.0, 0.5, vA ) - 3.0 * ${PEN_TOO_THICK} )`)),
  breath: (m) => redraw(m, puff("0.4 * smoothstep( 0.0, 0.14, vA )")),
  skiSpray: (m) => redraw(m, puff("smoothstep( 0.0, 0.5, vA )")),
  spindrift(m) {
    // grey on the white snow of the day, white on the blue snow of the night
    lastLine(m, `behind( 0.5 );\n${FLECK(DRIFT, "alpha - 0.3")}`);
    asFleck(m);
  },
  snowPuffs: (m) =>
    patched(
      m,
      "kunta-puff",
      `behind( 0.7 );\n${BODY(PAPER, `${PUFF_R} * smoothstep( 0.0, 0.3, opacity ) * ( 1.0 + 0.13 * sin( atan( vMapUv.y - 0.5, vMapUv.x - 0.5 ) * 3.0 ) ) - length( vMapUv - 0.5 )`)}`,
    ),
  looseSnow(m) {
    patched(m, "kunta-loose", `behind( 0.5 );\n${FLECK(DRIFT, "0.35 - length( gl_PointCoord - 0.5 )")}`);
    asFleck(m);
  },
  waterDrops: (m) => patched(m, "kunta-drops", `behind( 0.7 );\n${BODY(`atNight( ${glsl(INKS.workBlue)} )`, "0.42 - length( gl_PointCoord - 0.5 )")}`),
  coldBreath: hide,
  aurora: hide,
  eventAurora(m) {
    hide(m);
    eventAurora = m.uniforms.uAmt;
  },
  eventVeil(m) {
    hide(m);
    whiteout = m;
  },
  eventFlames: (m) =>
    redraw(
      m,
      `varying vec4 vC;
      void main() {
        behind( 0.9 );
        float r = length( gl_PointCoord - 0.5 );
        ${BODY(`r < 0.17 ? ${glsl(INKS.butter)} : ${glsl(INKS.rust)}`, "0.36 * smoothstep( 0.0, 0.4, vC.a ) - r")}
      }`,
    ),
  eventPuffs: (m) =>
    redraw(
      m,
      `varying vec4 vC;
      void main() {
        behind( 0.7 );
        ${BODY("lampLit( min( vC.rgb, 0.97 ) )", "0.42 * smoothstep( 0.0, 0.4, vC.a ) - length( gl_PointCoord - 0.5 )")}
      }`,
    ),
  /** Printed dots, each in the nearest of the strip's own inks, with no pen line round them. */
  rocketSparks(m) {
    flatSparks(m, `behind( ${ROCKET_SEEN} );\nfloat fleck = 0.5 * spark( 1.0 );\ngl_FragColor = vec4( sparkInk( vC ) * fleck, fleck );`, {
      grow: 0.8,
      least: 0.006,
      pars: SPARK_INK,
    });
    redraw(m, m.fragmentShader);
    asFleck(m);
  },
  rocketStreaks: (m) => void (m.visible = false),
  /** A lamp is a small butter-coloured disc. */
  lampHalos(m) {
    const today = m.onBeforeCompile;
    m.blending = THREE.NormalBlending;
    m.onBeforeCompile = (sh, renderer) => {
      today.call(m, sh, renderer);
      sh.uniforms.uReach = PLATE.uReach;
      sh.fragmentShader = swap(
        `uniform float uReach;\n${sh.fragmentShader}`,
        "#include <opaque_fragment>",
        `if ( opacity < 0.05 || uReach / gl_FragCoord.w > 0.9 || length( gl_PointCoord - 0.5 ) > ${Math.min(0.3, 0.2 / m.size).toFixed(4)} ) discard;\ngl_FragColor = vec4( ${glsl(INKS.butter)}, 1.0 );`,
      );
    };
    m.customProgramCacheKey = () => `kunta-lamp-${m.size}`;
  },
  signHalo: hide,
} satisfies ArtStyle["materials"];

const shown = (o: THREE.Object3D): boolean => {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
};

/** Snow, smoke and spray on a plate of their own, so the pen never outlines the things behind them on top of them. */
export class Air {
  readonly rt = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly stage = new THREE.Scene();
  private readonly things: THREE.Object3D[] = [];
  private from: THREE.Scene | null = null;
  private wait = 0;
  private readonly note = (o: THREE.Object3D): void => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (!m || !loose.has(m)) return;
    m.visible = true;
    o.layers.set(LAYER);
    // its parent brings it along
    if (!loose.has((o.parent as THREE.Mesh | null)?.material as THREE.Material)) this.things.push(o);
  };

  constructor(picture: THREE.WebGLRenderTarget) {
    PLATE.tGround.value = picture.depthTexture;
    PLATE.tPicture.value = picture.texture;
    this.stage.matrixAutoUpdate = this.stage.matrixWorldAutoUpdate = false;
  }

  setSize(w: number, h: number): void {
    this.rt.setSize(w, h);
    PLATE.uPlate.value.set(w, h);
  }

  private look(scene: THREE.Scene): void {
    this.from = scene;
    this.wait = LOOK_AGAIN_S;
    this.things.length = 0;
    scene.traverse(this.note);
  }

  /** The plate has no lamps, and the number of lamps is part of every shader: those built for the game's own scene do not fit here. */
  warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<unknown> {
    this.look(scene);
    const cast = this.stage.children;
    cast.length = 0;
    for (const o of this.things) cast.push(o);
    try {
      return renderer.compileAsync(this.stage, camera);
    } finally {
      cast.length = 0;
    }
  }

  /** Returns whether there was anything to draw. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number, reach: number, dark: number): boolean {
    this.wait -= dt;
    if (scene !== this.from || this.wait <= 0) this.look(scene);
    const cast = this.stage.children;
    cast.length = 0;
    for (let i = 0; i < this.things.length; i++) if (shown(this.things[i])) cast.push(this.things[i]);
    if (!cast.length) return false;
    PLATE.uReach.value = reach;
    PLATE.uDark.value = dark;
    PLATE.uClip.value.set(camera.near, camera.far);
    const eyes = camera.layers.mask;
    camera.layers.set(LAYER);
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(this.stage, camera);
    camera.layers.mask = eyes;
    return true;
  }
}
