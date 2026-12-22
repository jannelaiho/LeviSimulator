import * as THREE from "three";
import { INK_PASS } from "./page";

/** Things in the air are marks, not see-through colour: alpha 0 is read by the ink pass as bare paper (white), the middle tone (green) or solid ink (black). */
function mark(mat: THREE.ShaderMaterial): void {
  mat.blending = THREE.NoBlending;
  mat.fog = false;
}

/** The outer pixels of a point are only partly covered and would blend with what is behind into an ink ring. The smallest points keep the pixel in their middle. */
const RIM =
  "max( abs( gl_PointCoord.x - 0.5 ), abs( gl_PointCoord.y - 0.5 ) ) > max( 0.5 - 0.5 * fwidth( gl_PointCoord.x ), 0.51 * fwidth( gl_PointCoord.x ) )";

export function inkFlakes(mat: THREE.ShaderMaterial): void {
  mark(mat);
  mat.vertexShader = mat.vertexShader
    .replace("void main() {", "varying float vSeed;\nvoid main() {\nvSeed = seed;")
    .replace(
      "gl_PointSize = clamp(flakeSize * vStretch, 1.0, 14.0);",
      "gl_PointSize = vA < 0.12 ? 0.0 : clamp( flakeSize * 1.8 * vStretch, uScale * ( 0.006 + 0.009 * seed * seed ), uScale * 0.035 );",
    )
    .replace(
      "gl_PointSize = clamp(uScale * (0.05 + seed * 0.05) / max(d, 0.3), 1.0, 64.0);",
      "gl_PointSize = clamp( uScale * ( 0.03 + seed * 0.03 ) / max( d, 0.3 ), 1.0, uScale * 0.04 );",
    );
  const stretched = mat.vertexShader.includes("vFlakeAxis");
  mat.fragmentShader = `
    varying float vA, vSeed;
    ${stretched ? "varying vec2 vFlakeAxis;\nvarying float vStretch;" : ""}
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      ${stretched ? "c = vec2( dot( c, vec2( -vFlakeAxis.y, vFlakeAxis.x ) ) * vStretch, dot( c, vFlakeAxis ) );" : ""}
      float an = atan( c.y, c.x );
      float r = 0.4 + 0.07 * sin( an * 2.0 + vSeed * 31.0 ) + 0.04 * sin( an * 5.0 + vSeed * 77.0 );
      if ( vA < 0.12 || length( c ) > r || ${RIM} ) discard;
      gl_FragColor = vec4( 1.0, 1.0, 1.0, 0.0 );
    }`;
}

/** Snow blown along the ground: bare paper dots, seen only over a tone. Far dots under two pixels are left out, as they would only flicker. */
export function inkLooseSnow(mat: THREE.PointsMaterial): void {
  mat.blending = THREE.NoBlending;
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <opaque_fragment>",
      `float px = fwidth( gl_PointCoord.x );
      if ( px > 0.6 || length( gl_PointCoord - 0.5 ) > max( 0.3, 0.71 * px ) || ${RIM} ) discard;
      gl_FragColor = vec4( 1.0, 1.0, 1.0, 0.0 );`,
    );
  };
  mat.customProgramCacheKey = () => "manga-loose-snow";
}

/** Smoke is a paper body with the middle tone on the side away from the light, laid on in dabs that thin out with age. */
export function inkSmoke(mat: THREE.ShaderMaterial): void {
  mark(mat);
  mat.fog = true;
  mat.fragmentShader = mat.fragmentShader.replace(
    /gl_FragColor = [^;]*;[\s\S]*$/,
    `
    float body = smoothstep( 0.0, 0.35, vA );
    if ( vFogDepth > fogFar * 0.55 || r + ( n - 0.5 ) * 0.34 * body > 0.4 * body ) discard;
    float under = dot( vec2( c.x, -c.y ) * 2.0, normalize( vSun.xy + vec2( 1e-4 ) ) ) + ( noise( vec2( c.x * 5.0 + vSeed, c.y * 26.0 ) ) - 0.5 ) * 0.7;
    float ink = step( under, -0.08 );
    gl_FragColor = vec4( 1.0 - ink, 1.0, 1.0 - ink, 0.0 );
  }`,
  );
}

export function inkSpray(mat: THREE.ShaderMaterial): void {
  mark(mat);
  mat.fog = true;
  mat.fragmentShader = `
    varying float vA;
    #include <fog_pars_fragment>
    void main() {
      if ( vFogDepth > fogFar * 0.55 ) discard;
      vec2 c = gl_PointCoord - 0.5;
      float an = atan( c.y, c.x ) + vA * 31.0;
      if ( length( c ) > ( 0.34 + 0.09 * sin( an * 3.0 + vA * 9.0 ) + 0.05 * sin( an * 7.0 ) ) * smoothstep( 0.1, 0.7, vA ) ) discard;
      gl_FragColor = vec4( 1.0, 1.0, 1.0, 0.0 );
    }`;
}

/** Blowing snow is a ribbon of paper with one pen line along its edge, or it would be lost on the snow below. */
export function inkSpindrift(mat: THREE.ShaderMaterial): void {
  mark(mat);
  mat.fragmentShader = mat.fragmentShader.replace(
    /gl_FragColor = [^;]*;[\s\S]*$/,
    `
    float edge = ( alpha - 0.3 ) / max( fwidth( alpha ), 1e-5 );
    if ( edge < -0.8 || fwidth( alpha ) > 0.12 ) discard;
    float inside = step( 0.8, edge );
    gl_FragColor = vec4( inside, 1.0, inside, 0.0 );
  }`,
  );
}

const LAMP_R_M = 0.4;
const lampsUp = { value: 0 };

export function setLamps(night: number): void {
  lampsUp.value = night;
}

/** A lamp's halo is a bare disc of paper that grows as night falls. */
export function inkHalo(mat: THREE.PointsMaterial): void {
  mat.blending = THREE.NoBlending;
  const today = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, renderer) => {
    today.call(mat, s, renderer);
    Object.assign(s.uniforms, { uLampsUp: lampsUp, uInkPass: INK_PASS });
    s.fragmentShader = `uniform float uLampsUp, uInkPass;\n${s.fragmentShader}`.replace(
      "#include <opaque_fragment>",
      `#ifdef USE_FOG
        if ( vFogDepth > fogFar * 0.8 ) discard;
      #endif
      if ( length( gl_PointCoord - 0.5 ) >= max( ${Math.min(0.2, LAMP_R_M / mat.size).toFixed(4)}, 0.75 * fwidth( gl_PointCoord.x ) ) * opacity * uLampsUp * uInkPass ) discard;
      gl_FragColor = vec4( 1.0, 1.0, 1.0, 0.0 );`,
    );
  };
  mat.customProgramCacheKey = () => `manga-halo-${mat.size}`;
}

const bulb = (radius: string): string => `
      float px = fwidth( gl_PointCoord.x );
      if ( px > 0.4 || length( gl_PointCoord - 0.5 ) > max( ${radius}, 0.75 * px ) ) discard;
      gl_FragColor = vec4( 1.0, 1.0, 1.0, 0.0 );`;
const BULB_R_M = 0.05;

/** A bulb is a bare dot of paper. It does not twinkle, and one too small for a clean dot is left out. */
export function inkFairyLights(mat: THREE.ShaderMaterial | THREE.PointsMaterial): void {
  if (mat instanceof THREE.ShaderMaterial) {
    mark(mat);
    mat.fragmentShader = `void main() {${bulb("0.3")}\n}`;
    return;
  }
  mat.blending = THREE.NoBlending;
  const today = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, renderer) => {
    today.call(mat, s, renderer);
    s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", bulb((BULB_R_M / mat.size).toFixed(4)));
  };
  mat.customProgramCacheKey = () => "manga-bulbs";
}
