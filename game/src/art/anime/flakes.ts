import { FLECK_GLSL } from "./weatherPaint";

export const ANIME_FLAKE_PARS_VS = "varying float vSeed;\nuniform float uVeil, uStorm;\n";

// drawn flakes are bigger than today's dots, so fewer of them fill the air
const KEEP = "0.4";

// Three sizes, as if painted on three sheets. A flake shrinks away with distance instead of going see-through.
export const ANIME_FLAKE_VS = `
          float pick = seed / ${KEEP};
          float sheet = pick < 0.12 ? 2.0 : ( pick < 0.45 ? 1.25 : 0.75 );
          float wind = max(uStorm, 0.22 * smoothstep(0.5, 1.0, uVeil));
          vSeed = pick;
          vec3 blow = mat3(viewMatrix) * vec3(uVelocity.x, -1.6, uVelocity.y);
          vFlakeAxis = normalize(vec2(blow.x, -blow.y) + vec2(0.0001));
          vStretch = 1.0 + wind * (4.0 + 5.0 * fract(pick * 57.0));
          flakeSize = uScale * 0.08 * sheet * edge / max(d, 0.5);
          gl_PointSize = min(clamp(flakeSize, uScale * 0.0075, uScale * 0.05) * vStretch, uScale * 0.3);
          if (d < 1.2 || edge < 0.05 || pick > uDensity) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`;

const FINISH = `
          #include <tonemapping_fragment>
          #include <colorspace_fragment>`;

export const ANIME_FLAKE_FS = `
        ${FLECK_GLSL}
        varying vec2 vFlakeAxis;
        varying float vStretch, vSeed;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          vec2 p = vec2(dot(c, vec2(-vFlakeAxis.y, vFlakeAxis.x)) * vStretch, dot(c, vFlakeAxis));
          // a stroke tapers towards its tail
          p.x *= 1.0 + smoothstep(1.2, 3.0, vStretch) * (0.9 - 1.6 * p.y);
          vec2 f = fleck(p, vSeed * 13.0, 0.0);
          if (f.x < 0.02) discard;
          gl_FragColor = vec4(mix(uFleckShade, uFleckLit, f.y), f.x);${FINISH}
        }`;

export const ANIME_NEAR_VS = `
          vSeed = seed;
          float show = smoothstep(B * 0.5, B * 0.35, length(p - uCam));
          gl_PointSize = min(gl_PointSize * 0.7, uScale * 0.075) * show;
          if (d < 0.9 || seed > uAmt || show < 0.05) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`;

export const ANIME_NEAR_FS = `
        ${FLECK_GLSL}
        varying float vSeed;
        void main() {
          vec2 f = fleck(gl_PointCoord - 0.5, vSeed * 13.0, 0.0);
          if (f.x < 0.02) discard;
          gl_FragColor = vec4(mix(uFleckShade, uFleckLit, f.y), f.x);${FINISH}
        }`;
