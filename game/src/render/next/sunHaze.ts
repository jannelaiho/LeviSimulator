// Sunlight scattered in the valley haze: looking towards a low sun, the haze between the eye and a distant slope
// glows warm, and the glow narrows to a bright halo near the sun itself. Added to the atmosphere's fog chunk.
import * as THREE from "three";

/** [direction towards the sun x, y, z, strength]; shared by reference with every material's uniforms. */
export const SUN_HAZE_DIR = new Float32Array(4);
/** the light's colour times its intensity */
export const SUN_HAZE_COL = new Float32Array(4);

let patched = false;
export function patchSunHaze(): void {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk as Record<string, string>;
  const at = "gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );";
  if (!C.fog_fragment.includes(at)) throw new Error("sun haze: the atmosphere's fog chunk changed");
  C.fog_pars_fragment += `
#ifdef USE_FOG
  uniform vec4 uSunHaze, uSunHazeCol;
#endif
`;
  C.fog_fragment = C.fog_fragment.replace(
    at,
    `if ( uSunHaze.w > 0.0 ) {
    float mu = max( dot( normalize( fogRay ), uSunHaze.xyz ), 0.0 );
    // a wide forward lobe for the haze and a narrow one for the halo (two powers stand in for a phase function)
    float lobe = 0.22 * mu * mu * mu * mu + 0.5 * pow( mu, 40.0 );
    fogCol += uSunHazeCol.rgb * ( uSunHaze.w * lobe );
  }
  ${at}`,
  );
  const extra = { uSunHaze: { value: SUN_HAZE_DIR }, uSunHazeCol: { value: SUN_HAZE_COL } };
  Object.assign(THREE.UniformsLib.fog, extra);
  for (const lib of Object.values(THREE.ShaderLib))
    if (lib.uniforms && "fogColor" in lib.uniforms) Object.assign(lib.uniforms, { uSunHaze: { value: SUN_HAZE_DIR }, uSunHazeCol: { value: SUN_HAZE_COL } });
}

/** Per frame: toLight is the unit direction towards the light; sun is how much of it is the sun's disc (0..1). */
export function setSunHaze(light: THREE.DirectionalLight, toLight: THREE.Vector3, sun: number): void {
  SUN_HAZE_DIR[0] = toLight.x;
  SUN_HAZE_DIR[1] = toLight.y;
  SUN_HAZE_DIR[2] = toLight.z;
  SUN_HAZE_DIR[3] = sun;
  SUN_HAZE_COL[0] = light.color.r * light.intensity;
  SUN_HAZE_COL[1] = light.color.g * light.intensity;
  SUN_HAZE_COL[2] = light.color.b * light.intensity;
}
