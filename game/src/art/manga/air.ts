import * as THREE from "three";
import { flatSparks, flatStreak } from "../burst";
import { swap } from "./ground";
import { INK_PASS } from "./page";

/** Things in the air are marks, not see-through colour: alpha 0 is read by the ink pass as bare paper (white) or the middle tone (green). */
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

/** A round dab of paper, `radius` of its point wide, with the middle tone on the side away from the light. One too small for a clean shape is left out. */
const dab = (radius: string): string => `
      vec2 c = gl_PointCoord - 0.5;
      float r = ${radius};
      if ( r < 1.6 * fwidth( gl_PointCoord.x ) || length( c ) > r || ${RIM} ) discard;
      float ink = step( 0.25 * r, dot( c, vec2( 0.76, 0.65 ) ) );
      gl_FragColor = vec4( 1.0 - ink, 1.0, 1.0 - ink, 0.0 );`;

const dabs =
  (varying: string, radius: string) =>
  (mat: THREE.ShaderMaterial): void => {
    mark(mat);
    mat.fragmentShader = `varying ${varying};\nvoid main() {${dab(radius)}\n}`;
  };

export const inkBreath = dabs("float vA", "0.46 * smoothstep( 0.0, 0.12, vA )");
export const inkPuffs = dabs("vec4 vC", "0.44 * smoothstep( 0.0, 0.4, vC.a )");

/** Grains of thrown snow have no outline: around something this small it would be a black speck. */
export function inkSkiSpray(mat: THREE.ShaderMaterial): void {
  dabs("float vA", "0.5 * sqrt( clamp( vA * 2.2, 0.0, 1.0 ) )")(mat);
  mat.vertexShader = swap(mat.vertexShader, "uScale * aSize", "uScale * aSize * 1.8");
}

/** A flame is a drop of paper. The rim of an orange one holds it off pale snow; the wide faint glow around it is left out. */
export function inkFlames(mat: THREE.ShaderMaterial): void {
  mark(mat);
  mat.fragmentShader = `
    varying vec4 vC;
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      c.x *= 1.0 + 3.0 * max( 0.0, 0.1 - c.y );
      float r = length( c );
      if ( vC.a < 0.3 || r > max( 0.3, 0.71 * fwidth( gl_PointCoord.x ) ) || ${RIM} ) discard;
      float rim = step( 0.2, r ) * step( vC.g, 0.8 );
      gl_FragColor = vec4( 1.0 - rim, 1.0, 1.0 - rim, 0.0 );
    }`;
}

/** Pale sparks are paper and the deep colours the middle tone. They shrink away and do not twinkle. */
export function inkFireworks(mat: THREE.ShaderMaterial): void {
  mark(mat);
  mat.vertexShader = swap(mat.vertexShader, "a *= 0.65 + 0.35 * sin(age * 31.0 + aDir.w * 7.0);", "");
  mat.fragmentShader = `
    varying vec3 vC;
    varying float vA;
    void main() {
      float r = 0.45 * smoothstep( 0.0, 0.3, vA );
      if ( length( gl_PointCoord - 0.5 ) > max( r, 0.71 * fwidth( gl_PointCoord.x ) ) || vA < 0.05 ) discard;
      float ink = step( dot( vC, vec3( 0.3, 0.59, 0.11 ) ), 0.6 );
      gl_FragColor = vec4( 1.0 - ink, 1.0, 1.0 - ink, 0.0 );
    }`;
}

/** New Year: the same two marks as the village's fireworks, a little larger so that they do not pass for stars or snow. The tone is too faint for a point of a few pixels, which stays paper. */
export function inkRocketSparks(mat: THREE.ShaderMaterial): void {
  mark(mat);
  flatSparks(
    mat,
    `if ( spark() < 0.5 ) discard;
    float ink = step( dot( vC, vec3( 0.3, 0.59, 0.11 ) ), 0.6 ) * step( fwidth( gl_PointCoord.x ), 0.15 );
    gl_FragColor = vec4( 1.0 - ink, 1.0, 1.0 - ink, 0.0 );`,
    { grow: 1.3, least: 0.012 },
  );
}

/** Always paper: edge smoothing would turn most of a thin line in the middle tone into white specks. */
export function inkRocketStreaks(mat: THREE.LineBasicMaterial): void {
  mat.blending = THREE.NoBlending;
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = swap(s.fragmentShader, "#include <opaque_fragment>", flatStreak("gl_FragColor = vec4( 1.0, 1.0, 1.0, 0.0 );"));
  };
  mat.customProgramCacheKey = () => "manga-rocket-streaks";
}

/** The light to walk towards in a dream: a disc of paper with a ring, over everything. */
export function inkGuidingLight(mat: THREE.SpriteMaterial): void {
  mat.blending = THREE.NoBlending;
  mat.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      "#include <opaque_fragment>",
      `float r = length( vMapUv - 0.5 );
      if ( r > 0.3 ) discard;
      float ring = step( 0.17, r ) * step( r, 0.25 );
      gl_FragColor = vec4( 1.0 - ring, 1.0, 1.0 - ring, 0.0 );`,
    );
  };
  mat.customProgramCacheKey = () => "manga-guiding-light";
}
