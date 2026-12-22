import * as THREE from "three";
import { ANIME_ENABLED } from "../flags";
import { animeTone, patchAnimeTone } from "./anime/lowTier";

// Guarded: three puts the tone-mapping chunk in front of the final pass too, which would define it twice.
export const GRADE_GLSL = `
#ifndef PALETTE_GRADE
#define PALETTE_GRADE
vec3 paletteGrade(vec3 c, vec3 lo, vec3 hi, vec3 lift, float sat) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(lo, hi, smoothstep(0.03, 0.9, l));
  c += lift * (1.0 - smoothstep(0.0, 0.12, l));
  return max(mix(vec3(l), c, sat), 0.0);
}
#endif
`;

const GRADE_LO = new Float32Array(4); // tint, w: saturation
const GRADE_HI = new Float32Array(4); // tint, w: 1 while a frame is drawn without the final pass
const GRADE_LIFT = new Float32Array(3);
const FOG_LINEAR = new Float32Array(3);
const FOG_FINISHED = new Float32Array(3); // for materials that skip tone mapping

export const lowGradeUniforms = () => ({ gradeLo: { value: GRADE_LO }, gradeHi: { value: GRADE_HI }, gradeLift: { value: GRADE_LIFT } });

type Rgb = readonly [number, number, number];

export function beginLowGrade(lo: Rgb, hi: Rgb, sat: number, lift: Rgb): void {
  for (let i = 0; i < 3; i++) {
    GRADE_LO[i] = lo[i];
    GRADE_HI[i] = hi[i];
    GRADE_LIFT[i] = lift[i];
  }
  GRADE_LO[3] = sat;
  GRADE_HI[3] = 1;
}

export function endLowGrade(): void {
  GRADE_HI[3] = 0;
}

const smooth = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
const unit = (v: number) => Math.min(Math.max(v, 0), 1);

/** paletteGrade and three's ACESFilmicToneMapping, for a colour that reaches the screen without a tone-mapped shader. */
export function finishColor(from: THREE.Color, exposure: number, out: THREE.Color): THREE.Color {
  if (ANIME_ENABLED) return animeTone(from, exposure, out);
  const l = 0.2126 * from.r + 0.7152 * from.g + 0.0722 * from.b;
  const tint = smooth(0.03, 0.9, l);
  const lift = 1 - smooth(0, 0.12, l);
  const sat = GRADE_LO[3];
  const k = exposure / 0.6;
  const r = Math.max(l + (from.r * (GRADE_LO[0] + (GRADE_HI[0] - GRADE_LO[0]) * tint) + GRADE_LIFT[0] * lift - l) * sat, 0) * k;
  const g = Math.max(l + (from.g * (GRADE_LO[1] + (GRADE_HI[1] - GRADE_LO[1]) * tint) + GRADE_LIFT[1] * lift - l) * sat, 0) * k;
  const b = Math.max(l + (from.b * (GRADE_LO[2] + (GRADE_HI[2] - GRADE_LO[2]) * tint) + GRADE_LIFT[2] * lift - l) * sat, 0) * k;
  const x = fit(0.59719 * r + 0.35458 * g + 0.04823 * b);
  const y = fit(0.076 * r + 0.90834 * g + 0.01566 * b);
  const z = fit(0.0284 * r + 0.13383 * g + 0.83777 * b);
  out.r = unit(1.60475 * x - 0.53108 * y - 0.07367 * z);
  out.g = unit(-0.10208 * x + 1.10813 * y - 0.00605 * z);
  out.b = unit(-0.00327 * x - 0.07276 * y + 1.07602 * z);
  return out;
}

const finishedFog = new THREE.Color();
const finishedBackground = new THREE.Color();
let sceneFog: THREE.Color | null = null;
let sceneBackground: THREE.Color | null = null;

// The colour objects are swapped, not written: the sky, ice and window materials hold the fog colour itself.
function sceneStarts(this: THREE.Scene, renderer: THREE.WebGLRenderer): void {
  const grading = GRADE_HI[3] > 0;
  if (this.fog) {
    this.fog.color.toArray(FOG_LINEAR);
    if (grading) {
      sceneFog = this.fog.color;
      this.fog.color = finishColor(sceneFog, renderer.toneMappingExposure, finishedFog);
    }
    this.fog.color.toArray(FOG_FINISHED);
  }
  if (grading && this.background instanceof THREE.Color) {
    sceneBackground = this.background;
    this.background = finishColor(sceneBackground, renderer.toneMappingExposure, finishedBackground);
  }
}

function sceneEnds(this: THREE.Scene): void {
  if (sceneFog && this.fog) this.fog.color = sceneFog;
  if (sceneBackground) this.background = sceneBackground;
  sceneFog = sceneBackground = null;
}

const TONE_THEN_FOG = /(#include <tonemapping_fragment>\s*#include <colorspace_fragment>)(\s*)#include <fog_fragment>/;

/** Call after the other fog patches: it copies the finished fog chunk. */
export function patchLowGrade(): void {
  const C = THREE.ShaderChunk as Record<string, string>;
  const tone = "gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );";
  const fog = "vec3 fogCol = fogColor;";
  if (!C.tonemapping_fragment.includes(tone) || !C.fog_fragment.includes(fog)) throw new Error("low grade: the tone-mapping or fog chunk changed");

  C.tonemapping_pars_fragment += `
uniform vec4 gradeLo, gradeHi;
uniform vec3 gradeLift;
${GRADE_GLSL}
`;
  // Only opaque surfaces are lifted: a lift on a glow sprite's black border would show its square.
  C.tonemapping_fragment = C.tonemapping_fragment.replace(
    tone,
    `if ( gradeHi.w > 0.0 ) {
		#ifdef OPAQUE
			vec3 gradeLift_ = gradeLift;
		#else
			vec3 gradeLift_ = vec3( 0.0 );
		#endif
		gl_FragColor.rgb = paletteGrade( gl_FragColor.rgb, gradeLo.rgb, gradeHi.rgb, gradeLift_, gradeLo.w );
	}
	${tone}`,
  );

  if (ANIME_ENABLED) patchAnimeTone();

  // Three mixes fog in after tone mapping, in screen colours. Mixed in before, as the final pass sees it, distant ground meets the graded sky.
  C.fog_linear_fragment = C.fog_fragment.replace(
    fog,
    `#ifdef TONE_MAPPING
    vec3 fogCol = fogLinear;
  #else
    vec3 fogCol = fogFinished;
  #endif`,
  );
  C.fog_pars_fragment += `
#ifdef USE_FOG
  uniform vec3 fogLinear, fogFinished;
#endif
`;
  const fogUniform = { fogLinear: { value: FOG_LINEAR }, fogFinished: { value: FOG_FINISHED } };
  Object.assign(THREE.UniformsLib.fog, fogUniform);
  for (const lib of Object.values(THREE.ShaderLib)) {
    if (!lib.uniforms) continue;
    Object.assign(lib.uniforms, lowGradeUniforms());
    if (!("fogColor" in lib.uniforms)) continue;
    Object.assign(lib.uniforms, fogUniform);
    if (!lib.fragmentShader.includes("#include <fog_fragment>")) continue;
    if (!TONE_THEN_FOG.test(lib.fragmentShader)) throw new Error("low grade: three's fragment chunk order changed");
    lib.fragmentShader = lib.fragmentShader.replace(TONE_THEN_FOG, "#include <fog_linear_fragment>$2$1");
  }
  // Every scene has its own fog (village, interiors, call video), so it is read as each one starts to draw.
  THREE.Scene.prototype.onBeforeRender = sceneStarts as THREE.Object3D["onBeforeRender"];
  THREE.Scene.prototype.onAfterRender = sceneEnds;
}
