import * as THREE from "three";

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

  // Three mixes fog in after tone mapping, in screen colours. Mixed in before, as the final pass sees it, distant ground meets the graded sky.
  C.fog_linear_fragment = C.fog_fragment.replace(fog, "vec3 fogCol = fogLinear;");
  C.fog_pars_fragment += `
#ifdef USE_FOG
  uniform vec3 fogLinear;
#endif
`;
  const fogUniform = { fogLinear: { value: FOG_LINEAR } };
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
  THREE.Scene.prototype.onBeforeRender = function (this: THREE.Scene) {
    if (this.fog) this.fog.color.toArray(FOG_LINEAR);
  };
}
