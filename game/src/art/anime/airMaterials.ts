import type * as THREE from "three";
import { flatSparks, flatStreak } from "../burst";
import type { ArtStyle } from "../hooks";
import { edit } from "./edit";
import { ANIME_FLAKE_FS, ANIME_FLAKE_PARS_VS, ANIME_FLAKE_VS, ANIME_NEAR_FS, ANIME_NEAR_VS } from "./flakes";
import {
  ANIME_BREATH_FS,
  ANIME_BURST_FS,
  ANIME_CANNON_F,
  ANIME_DAB_MAP,
  ANIME_FLAME_FS,
  ANIME_LOOSE_MAP,
  ANIME_PUFF_FS,
  ANIME_SPINDRIFT_OUT,
  ANIME_SMOKE_F,
  ANIME_SPRAY_FS,
  ANIME_SPRAY_PARS_VS,
  ANIME_SPRAY_VS,
} from "./puffs";
import { AIR, FLAKE, FLECK, FLECK_GLSL } from "./weatherPaint";

/** Swaps what a shader does before it writes its fog and finished colour. */
function newBody(text: string, body: string): string {
  const from = text.indexOf("void main() {");
  const to = text.indexOf("#include <fog_linear_fragment>");
  if (from < 0 || to < 0) throw new Error("anime: a particle shader changed");
  return `${text.slice(0, from)}${FLECK_GLSL}\nvoid main() {${body}\n${text.slice(to)}`;
}

const atEnd = (vertex: string, pars: string, code: string): string => {
  const end = vertex.lastIndexOf("}");
  return `${pars}${vertex.slice(0, end)}${code}\n}`;
};

function paint(m: THREE.ShaderMaterial, fragment: string, paints = FLECK): void {
  Object.assign(m.uniforms, paints);
  m.fragmentShader = fragment;
}

const dabShader: THREE.Material["onBeforeCompile"] = (shader) => {
  Object.assign(shader.uniforms, FLECK);
  shader.fragmentShader = edit(edit(shader.fragmentShader, "#include <map_fragment>", ANIME_DAB_MAP), "void main() {", `${FLECK_GLSL}\nvoid main() {`);
};

const looseShader: THREE.Material["onBeforeCompile"] = (shader) => {
  Object.assign(shader.uniforms, FLAKE);
  shader.fragmentShader = edit(
    edit(shader.fragmentShader, "#include <map_particle_fragment>", ANIME_LOOSE_MAP),
    "void main() {",
    `${FLECK_GLSL}\nvoid main() {`,
  );
};

/** Everything loose in the air: drawn as flat shapes in the two snow paints, worn away instead of faded. */
export const snowInTheAir = {
  snowfall(m) {
    Object.assign(m.uniforms, AIR);
    m.vertexShader = atEnd(m.vertexShader, ANIME_FLAKE_PARS_VS, ANIME_FLAKE_VS);
    paint(m, ANIME_FLAKE_FS, FLAKE);
  },
  snowfallNear(m) {
    m.vertexShader = atEnd(m.vertexShader, "varying float vSeed;\n", ANIME_NEAR_VS);
    paint(m, ANIME_NEAR_FS, FLAKE);
  },
  smoke(m) {
    m.vertexShader = edit(m.vertexShader, "gl_PointSize = ", "size *= 0.72;\n          gl_PointSize = ");
    paint(m, newBody(m.fragmentShader, ANIME_SMOKE_F));
  },
  cannonSpray(m) {
    paint(m, newBody(m.fragmentShader, ANIME_CANNON_F));
  },
  breath(m) {
    paint(m, ANIME_BREATH_FS, FLAKE);
  },
  skiSpray(m) {
    m.vertexShader = atEnd(m.vertexShader, ANIME_SPRAY_PARS_VS, ANIME_SPRAY_VS);
    paint(m, ANIME_SPRAY_FS, FLAKE);
  },
  snowPuffs(m) {
    m.onBeforeCompile = dabShader;
  },
  spindrift(m) {
    const today = "gl_FragColor = vec4(uAmbient + uSun * (0.55 + 0.9 * glow), min(alpha, 0.85));";
    paint(m, edit(edit(m.fragmentShader, today, ANIME_SPINDRIFT_OUT), "void main() {", "uniform vec3 uFleckLit, uFleckShade;\n        void main() {"));
  },
  looseSnow(m) {
    m.onBeforeCompile = looseShader;
  },
  coldBreath(m) {
    m.visible = false;
  },
  eventFlames(m) {
    m.fragmentShader = ANIME_FLAME_FS;
  },
  eventPuffs(m) {
    paint(m, ANIME_PUFF_FS);
  },
  eventVeil(m) {
    m.visible = false;
  },
  fireworks(m) {
    m.fragmentShader = ANIME_BURST_FS;
  },
  /** A disc of pure colour with a bare white middle, once it is near enough to have one. */
  rocketSparks(m) {
    flatSparks(
      m,
      `float disc = spark();
      float middle = step( length( gl_PointCoord - 0.5 ), 0.11 * vFade );
      gl_FragColor = vec4( mix( vC, vec3( 1.0 ), middle ) * disc, 1.0 );`,
    );
  },
  rocketStreaks(m) {
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = edit(shader.fragmentShader, "#include <opaque_fragment>", flatStreak("gl_FragColor = vec4( hue * 0.6, 1.0 );"));
    };
    m.customProgramCacheKey = () => "anime-rocket-streaks";
  },
} satisfies ArtStyle["materials"];
