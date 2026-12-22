import { FLECK_GLSL } from "./weatherPaint";

const FINISH = `
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`;

export const ANIME_BREATH_FS = `
        ${FLECK_GLSL}
        varying float vA;
        #include <fog_pars_fragment>
        void main() {
          vec2 f = fleck(gl_PointCoord - 0.5, 1.7, 1.0 - min(vA * 7.0, 1.0));
          gl_FragColor = vec4(mix(uFleckShade, uFleckLit, 0.35 + 0.65 * f.y), f.x * 0.85);
          #include <fog_linear_fragment>${FINISH}`;

export const ANIME_SPRAY_PARS_VS = "varying float vSeed;\n";
export const ANIME_SPRAY_VS = `
          vSeed = float(gl_VertexID % 97) * 0.37;
          gl_PointSize = min(gl_PointSize * 1.5, uScale * 0.05) * smoothstep(0.0, 0.16, vA);`;

export const ANIME_SPRAY_FS = `
        ${FLECK_GLSL}
        varying float vA, vSeed;
        #include <fog_pars_fragment>
        void main() {
          vec2 f = fleck(gl_PointCoord - 0.5, vSeed, 0.35 * (1.0 - min(vA * 2.5, 1.0)));
          if (f.x < 0.02) discard;
          gl_FragColor = vec4(mix(uFleckShade, uFleckLit, f.y), f.x);
          #include <fog_linear_fragment>${FINISH}`;

export const ANIME_SMOKE_F = `
  vec2 f = fleck(gl_PointCoord - 0.5, vSeed, 1.05 * vLife * vLife + 0.1);
  if (f.x < 0.02) discard;
  float glow = step(vLife, 0.16) * f.y;
  gl_FragColor = vec4(mix(uFleckShade, mix(uFleckShade, uFleckLit, 0.62), f.y) + uLamp * glow, f.x);`;

export const ANIME_CANNON_F = `
  vec2 f = fleck(gl_PointCoord - 0.5, vA * 9.0, 1.0 - min(vA * 2.2, 1.0));
  if (f.x < 0.02) discard;
  gl_FragColor = vec4(mix(uFleckShade, uFleckLit, f.y), f.x);`;

export const ANIME_PUFF_FS = `
        ${FLECK_GLSL}
        varying vec4 vC;
        void main() {
          vec2 f = fleck(gl_PointCoord - 0.5, vC.a * 5.0, 1.0 - min(vC.a * 2.6, 1.0));
          if (f.x < 0.02) discard;
          gl_FragColor = vec4(vC.rgb * mix(uFleckShade, uFleckLit, f.y), f.x);${FINISH}`;

/** A flame is a hot heart in one flat disc of its colour. The faint wide glow round a torch would show as a hard-edged slab where the slope cuts it. */
export const ANIME_FLAME_FS = `
        varying vec4 vC;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float w = fwidth(d);
          float a = 0.3 * smoothstep(0.44 + w, 0.44 - w, d) + 0.7 * smoothstep(0.2 + w, 0.2 - w, d);
          gl_FragColor = vec4(vC.rgb * a * vC.a * step(0.25, vC.a), 1.0);
        }`;

export const ANIME_BURST_FS = `
        varying vec3 vC; varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = step(d, 0.25 + 0.4 * vA) * step(0.04, vA);
          gl_FragColor = vec4(vC * a * 1.3, 1.0);
        }`;

export const ANIME_SPINDRIFT_OUT = `
          float stream = smoothstep(0.13, 0.13 + max(fwidth(alpha), 0.004) * 1.5, alpha);
          if (stream < 0.02) discard;
          float crest = smoothstep(0.24, 0.24 + max(fwidth(alpha), 0.004) * 1.5, alpha);
          gl_FragColor = vec4(mix(mix(uFleckShade, uFleckLit, 0.6), uFleckLit, crest), stream);`;

export const ANIME_LOOSE_MAP = `
  vec2 dab = fleck( gl_PointCoord - 0.5, 2.3, 0.0 );
  if ( dab.x < 0.02 ) discard;
  diffuseColor = vec4( mix( uFleckShade, uFleckLit, dab.y ), dab.x );`;

/** Replaces a sprite's soft texture. `opacity` arrives fading from about 0.55 to 0 and drives the wear instead. */
export const ANIME_DAB_MAP = `
  vec2 dabAt = vMapUv - 0.5;
  dabAt.y = -dabAt.y;
  vec2 dab = fleck( dabAt, 2.3, 1.0 - min( opacity * 1.9, 1.0 ) );
  if ( dab.x < 0.02 ) discard;
  diffuseColor = vec4( mix( uFleckShade, uFleckLit, dab.y ), dab.x );`;
