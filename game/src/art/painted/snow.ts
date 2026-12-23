import * as THREE from "three";
import { fellY } from "../../world/fell";
import { HILL_GLSL, RUN_GLSL, slopeUniforms } from "../slopeMap";
import { edit, repaint } from "./tag";

/**
 * Snow as a painter of the northern winter mixes it: hardly ever white, and every change of tone says something.
 * Cooler and darker is steeper, or turned from the south. Creamy is loose snow, blue-grey is snow pressed hard.
 * A groomed run is ruled in passes of the machine; where it is steep and busy it is scraped to the hard snow.
 */
const PAINTED_SNOW_F = `
{
  float hi = max(col.r, max(col.g, col.b)), lo = min(col.r, min(col.g, col.b));
  float white = smoothstep(0.26, 0.4, dot(col, vec3(0.3333))) * (1.0 - smoothstep(0.14, 0.3, hi - lo)) * (1.0 - lake * 0.5);
  vec2 wpX = dFdx(wp), wpY = dFdy(wp);
  if (white > 0.0) {
  const vec3 CREAM = vec3(0.98, 0.935, 0.85), PLAIN = vec3(0.87, 0.88, 0.87), COOL = vec3(0.67, 0.745, 0.80), DEEP = vec3(0.47, 0.57, 0.67);
  vec3 trod = vec3(0.79, 0.81, 0.79);
  vec2 wd = vec2(0.8, 0.6), wc = vec2(-0.6, 0.8);
  vec2 q = vec2(dot(wp, wd), dot(wp, wc));
  vec3 hill = hillAt(wp);
  float climb = length(hill.xy);
  float ragged = nz(wp / 5.3) - 0.5;

  float plane = 0.74 + dot(-hill.xy, vec2(-0.33, 0.94)) * 0.75 - climb * 1.0 + hill.z * 0.7 + (nz(q / vec2(83.0, 37.0) + 0.2) - 0.5) * 0.75 + ragged * 0.16;
  vec3 paint = mix(DEEP, COOL, smoothstep(0.10, 0.18, plane));
  paint = mix(paint, mix(COOL, PLAIN, 0.5), smoothstep(0.30, 0.37, plane));
  paint = mix(paint, PLAIN, smoothstep(0.47, 0.54, plane));
  paint = mix(paint, CREAM, smoothstep(0.66, 0.74, plane));

  float walked = clamp(max(smoothstep(0.02, 0.3, fpath), yt * 0.8) + village * 0.35, 0.0, 1.0) * off;
  if (walked > 0.0) {
    float patchy = nz(wp / 9.0) * 0.7 + nz(wp / 2.6) * 0.3;
    paint = mix(paint, trod, walked * smoothstep(0.44, 0.52, patchy));
    if (nearF > 0.0) {
      float steps = smoothstep(0.66, 0.70, nz(wp / 0.33) * 0.7 + nz(wp / 1.5) * 0.3) * walked * nearF;
      paint = mix(paint, trod * 0.86, steps * 0.55);
    }
  }

  float wildF = (1.0 - pcov) * (1.0 - rmask) * (1.0 - walked) * (1.0 - smoothstep(90.0, 320.0, dist));
  float lee = 0.0;
  if (wildF > 0.0) {
  float windy = smoothstep(${fellY(440).toFixed(1)}, ${fellY(485).toFixed(1)}, vWPos.y);
  float ph = q.x / mix(6.4, 3.4, step(0.5, windy)) + nz(q / vec2(16.0, 9.0)) * 3.2;
  float saw = fract(ph);
  float where = smoothstep(0.46, 0.56, nz(q / vec2(29.0, 13.0) + 0.7) + windy * 0.12) * wildF;
  lee = smoothstep(0.78, 0.84, saw) * (1.0 - smoothstep(0.95, 1.0, saw)) * where;
  float crest = smoothstep(0.55, 0.74, saw) * (1.0 - smoothstep(0.78, 0.81, saw)) * where;
  paint = mix(paint, mix(paint, CREAM, 0.75) * 1.02, crest);
  paint = mix(paint, paint * vec3(0.76, 0.83, 0.90), lee);
  }

  vec2 down;
  float across, along;
  float edge = 0.0, seamN = 0.0;
  vec2 over = vec2(0.0);
  if (runAt(wp, down, across, along) && lake < 0.5) {
    over = vec2(-down.y, down.x);
    float firm = pcov * (1.0 - rmask);
    vec2 runX = vec2(dot(wpX, down), dot(wpX, over)), runY = vec2(dot(wpY, down), dot(wpY, over));
    if (firm > 0.0) {
    // "laps" is a whole number of noise tiles in the 128 m after which the metres along a run start over
    #define nzRun(laps, wide) textureGrad(uDetail, vec2(along * laps / 128.0, across / wide), runX * vec2(laps / 128.0, 1.0 / wide), runY * vec2(laps / 128.0, 1.0 / wide)).r
    float wob = (nz(wp / 37.0) - 0.5) * 1.1;
    float t = (across + wob) / 5.0, lane = floor(t), f = fract(t);
    float turnOf = mod(lane, 2.0), tone = hsh(vec2(lane, 3.0));
    float seen = 1.0 - smoothstep(260.0, 700.0, dist);
    vec3 pressed = mix(paint, COOL, 0.5);
    pressed *= 1.0 + ((turnOf - 0.5) * 0.21 + (tone - 0.5) * 0.06) * seen * (1.0 - uPowder);
    float comb = nzRun(10.0, 0.42) - 0.5;
    pressed *= 1.0 + comb * 0.34 * (1.0 - smoothstep(18.0, 60.0, dist)) * (1.0 - uPowder);
    float busy = smoothstep(0.13, 0.30, climb) * 0.30 + nz(wp / 211.0) * 0.12 - 0.07;
    float worn = nzRun(2.0, 17.0) * 0.45 + nz(wp / 71.0) * 0.17 + nzRun(4.0, 4.6) * 0.38 + busy;
    float scraped = smoothstep(0.60, 0.65, worn), heap = smoothstep(0.53, 0.57, worn) * (1.0 - scraped);
    pressed = mix(pressed, mix(COOL, DEEP, 0.45 + (nzRun(14.0, 0.9) - 0.5) * 0.7), scraped * 0.75 * (1.0 - uPowder));
    pressed = mix(pressed, mix(PLAIN, CREAM, 0.6), heap * 0.65);
    float cut = 0.0, thrown = 0.0;
    float cuts = (1.0 - smoothstep(50.0, 150.0, dist)) * (1.0 - uPowder * 0.8);
    float wide = max(0.11, 0.8 * (abs(runX.y) + abs(runY.y)));
    if (cuts > 0.0) for (int k = 0; k < 2; k++) {
      float fk = float(k), bend = (2.0 - fk) * 6.2832 / 128.0;
      float s = across + (2.2 + fk * 1.4) * sin(along * bend + fk * 2.3);
      float u = s / 7.5 + fk * 0.37, d = (fract(u) - 0.5) * 7.5;
      float on = step(0.45, hsh(vec2(floor(u), fk + floor(along / 64.0))));
      cut = max(cut, on * (1.0 - smoothstep(wide * 0.6, wide, abs(d))) * min(1.0, 0.16 / wide));
      thrown = max(thrown, on * (1.0 - smoothstep(0.12, 0.3, abs(d - 0.32))) * min(1.0, 0.16 / wide));
    }
    pressed = mix(pressed, pressed * vec3(0.74, 0.80, 0.86), cut * cuts);
    pressed = mix(pressed, CREAM, thrown * cuts * 0.5);
    float ridge = (1.0 - smoothstep(0.03, 0.06, f)) * smoothstep(0.35, 0.5, textureGrad(uDetail, vec2(along * 18.0 / 128.0, lane * 0.31), runX * vec2(18.0 / 128.0, 0.0), runY * vec2(18.0 / 128.0, 0.0)).r);
    float ridgeShade = smoothstep(0.03, 0.05, f) * (1.0 - smoothstep(0.08, 0.13, f));
    float fine = (1.0 - smoothstep(70.0, 200.0, dist)) * (1.0 - uPowder) * (1.0 - scraped);
    pressed = mix(pressed, CREAM, ridge * fine * 0.7);
    pressed *= 1.0 - ridgeShade * fine * 0.10;
    paint = mix(paint, pressed, firm);
    seamN = ridge * fine;
    }
    float rim = abs(across) + (nz(wp / 3.1) - 0.5) * 1.6;
    // where two runs flow into one there is no untouched side, only a low ridge
    float outer = 1.0 - smoothstep(0.3, 0.5, length(texture2D(uSurf, suv + over * sign(across) * 5.0 / (2.0 * uHalf)).rg * 2.0 - 1.0));
    float away = (1.0 - smoothstep(180.0, 420.0, dist)) * mix(0.22, 1.0, outer);
    float lip = smoothstep(14.6, 15.4, rim) * (1.0 - smoothstep(16.6, 17.3, rim));
    float foot = smoothstep(16.9, 17.5, rim) * (1.0 - smoothstep(18.4, 20.2, rim));
    paint = mix(paint, CREAM * 1.02, lip * away * (1.0 - rmask) * 0.85);
    paint = mix(paint, mix(COOL, DEEP, 0.6), foot * away * (1.0 - pcov) * off * 0.75);
    edge = (lip - foot) * away;
  }

  col = mix(col, paint, white);
  vec2 tilt = (vec2(nz(wp / 23.0 + 0.13), nz(wp / 23.0 + 0.61)) - 0.5) * 0.3 + (vec2(nz(wp / 6.0 + 0.37), nz(wp / 6.0 + 0.81)) - 0.5) * 0.12;
  surfN.xz = mix(surfN.xz, tilt * (1.0 - rmask) * (1.0 - pcov * 0.6) + wd * lee * 0.7 + over * (seamN * 0.2), white);
  }
}
`;

/** Fine relief of the plain look, several reads of the noise each, which the paint covers. The blue of the hollows stays: where it is strong it shows through. */
const UNDER_PAINT = [
  ["surfN.xz += off * (vec2(nz(wp / 5.0 + 0.31), nz(wp / 5.0 + 0.67)) - 0.5) * (0.7 + 0.5 * under) * (0.4 + 0.6 * nearF);", ""],
  ["if (open * nearF > 0.0) {", "if (false) {"],
  [", Dx = nz(dq + vec2(0.04, 0.0)), Dz = nz(dq + vec2(0.0, 0.04));", ";"],
  ["vec2 dg = vec2(Dx - D0, Dz - D0) / 0.04;", ""],
  ["vec2 gw = vec2(0.8, 0.6) * dg.x / 13.0 + vec2(-0.6, 0.8) * dg.y / 29.0;", ""],
  ["float dAmp = 0.25 + 0.95 * smoothstep(0.3, 0.7, nz(wp / 173.0 + 0.21));", ""],
  ["surfN.xz -= gw * 2.2 * deepP * (0.5 + 0.5 * nearF) * dAmp;", ""],
  ["if (berm * off > 0.0) surfN.xz", "if (false) surfN.xz"],
  ["if (grainF > 0.0) {", "if (false) {"],
  ["for (int k = 0; k < 3; k++) {", "for (int k = 0; k < 0; k++) {"],
] as const;

export function paintedSnow(today: string): string {
  let text = today;
  for (const [from, to] of [...UNDER_PAINT, ["diffuseColor.rgb = col;", `${PAINTED_SNOW_F}diffuseColor.rgb = col;`]]) text = edit(text, from, to);
  return text;
}

/** Low sun only grazes level snow, so lean the snow towards it: otherwise shade and light come out the same white. */
export const PAINTED_SNOW_NORMAL_F = `#if NUM_DIR_LIGHTS > 0
normal = normalize(normal + directionalLights[0].direction * 0.42 * uSnowDay);
#endif
`;

const BEFORE_SUN = "#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )";

/** Under a floodlight the paint still shows: only the light is held back, never the difference between two tones. Direct sun and the sky in the lake ice stay as they are. */
export const lampShoulder = (sunny: string, share: string): string => `{
  vec3 sunny = ${sunny}, rest = outgoingLight - sunny, restC = rest / max(diffuseColor.rgb, vec3(0.02));
  float most = max(restC.r, max(restC.g, restC.b));
  const float KNEE = 0.45, TOP = 0.86;
  if (most > KNEE) {
    float held = (KNEE + (TOP - KNEE) * (1.0 - exp(-(most - KNEE) / (TOP - KNEE)))) / most;
    outgoingLight = sunny + rest * mix(1.0, held, ${share});
  }
}
#include <opaque_fragment>`;

export function paintedGround(m: THREE.Material): void {
  repaint(
    m,
    (sh) => {
      Object.assign(sh.uniforms, slopeUniforms);
      for (const [at, by] of [
        ["void main() {", `${HILL_GLSL}${RUN_GLSL}void main() {`],
        ["#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin],
        [BEFORE_SUN, `vec3 lampsNear = reflectedLight.directDiffuse;\n${BEFORE_SUN}`],
        ["#include <opaque_fragment>", lampShoulder("reflectedLight.directDiffuse - lampsNear", "1.0 - lake")],
      ]) {
        if (!sh.fragmentShader.includes(at)) throw new Error(`painted: the ground has no ${at}`);
        sh.fragmentShader = sh.fragmentShader.replace(at, by);
      }
    },
    "slopes",
  );
}
