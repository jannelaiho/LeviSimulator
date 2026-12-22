import * as THREE from "three";

const C = THREE.ShaderChunk as Record<string, string>;

const TONE = `
vec3 animeTone( vec3 c ) {
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = max( mix( vec3( l ), c, 1.06 ), 0.0 );
  return mix( c, 1.0 - 0.32 * exp( -( c - 0.68 ) / 0.32 ), step( 0.68, c ) );
}
`;

/** Phones skip the final pass, so the same tone curve goes into every material there. */
export function patchAnimeTone(): void {
  C.tonemapping_pars_fragment += TONE;
  const plain = "gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );";
  if (!C.tonemapping_fragment.includes(plain)) throw new Error("anime: tonemapping_fragment changed");
  C.tonemapping_fragment = C.tonemapping_fragment.replace(
    plain,
    "gl_FragColor.rgb = gradeHi.w > 0.0 ? animeTone( gl_FragColor.rgb * toneMappingExposure ) : toneMapping( gl_FragColor.rgb );",
  );
}

/** animeTone for a colour that reaches the screen without a shader. */
export function animeTone(from: THREE.Color, exposure: number, out: THREE.Color): THREE.Color {
  const l = 0.2126 * from.r + 0.7152 * from.g + 0.0722 * from.b;
  const f = (v: number) => {
    const c = Math.max(l + (v - l) * 1.06, 0) * exposure;
    return c < 0.68 ? c : 1 - 0.32 * Math.exp(-(c - 0.68) / 0.32);
  };
  return out.setRGB(f(from.r), f(from.g), f(from.b), THREE.LinearSRGBColorSpace);
}
