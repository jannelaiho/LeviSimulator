import * as THREE from "three";
import { repaint } from "./tag";

const swap = (text: string, from: string, to: string): string => {
  if (!text.includes(from)) throw new Error(`painted: the village shader changed near "${from}"`);
  return text.replace(from, () => to);
};

const PAINT_NOISE = `#include <common>
float paintHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float paintLay(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(
    mix(mix(paintHash(i), paintHash(i + e.yxx), f.x), mix(paintHash(i + e.xyx), paintHash(i + e.yyx), f.x), f.y),
    mix(mix(paintHash(i + e.xxy), paintHash(i + e.yxy), f.x), mix(paintHash(i + e.xyy), paintHash(i + e.yyy), f.x), f.y),
    f.z);
}
float paintCut(float x, float at) { return smoothstep(at - 0.05, at + 0.05, x); }`;

/** The blue of the sky belongs in the snow's shade; at full strength it turns cream walls turquoise and yellow ones lime. */
const PLAIN_AIR = "mix(hemisphereLights[0].skyColor, dot(hemisphereLights[0].skyColor, vec3(0.2126, 0.7152, 0.0722)) * vec3(1.05, 1.0, 0.92), 0.75) * 2.2";

/** Two coats that do not quite cover each other, then a drier stroke along the timber. Glass and window frames stay clean. */
const walls = (logs: boolean): string => `
{
  vec3 texel = sampledDiffuseColor.rgb;
  float pane = smoothstep(0.003, 0.019, texel.b - texel.r);
  float timber = (1.0 - pane) * (1.0 - smoothstep(0.72, 0.8, texel.r));
  diffuseColor.rgb *= mix(vec3(1.0), ${logs ? "mix(vec3(0.62), texel, 0.72) / max(texel, vec3(0.03))" : "mix(vec3(0.63), texel, 0.2 + 0.7 * paintCut(paintLay(vGWPos * vec3(0.9, 0.35, 0.9)), 0.56)) / max(texel, vec3(0.03))"}, timber);
  float coat = paintLay(vGWPos * vec3(0.31, 0.42, 0.31)) * 0.62 + paintLay(vGWPos * vec3(0.95, 0.8, 0.95) + 7.0) * 0.38;
  float dry = paintLay(vGWPos * ${logs ? "vec3(0.7, 4.7, 0.7)" : "vec3(5.4, 0.55, 5.4)"} + 19.0);
  vec3 lay = mix(vec3(0.84, 0.90, 0.98), vec3(1.0), paintCut(coat, 0.41));
  lay = mix(lay, vec3(1.13, 1.06, 0.93), paintCut(coat, 0.57));
  lay *= mix(0.93, 1.07, paintCut(dry, 0.5));
  float hi = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), lo = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float chalk = smoothstep(0.42, 0.62, lo) * (1.0 - smoothstep(0.1, 0.25, hi - lo)) * (1.0 - pane);
  lay = mix(lay, mix(vec3(0.64, 0.64, 0.62), vec3(0.75, 0.72, 0.65), paintCut(coat * 0.7 + dry * 0.3, 0.49)), chalk);
  diffuseColor.rgb *= mix(vec3(1.0), lay, max(timber, chalk));
}`;

export const paintedWalls =
  (logs: boolean) =>
  (m: THREE.MeshLambertMaterial): void => {
    repaint(
      m,
      (sh) => {
        let f = swap(sh.fragmentShader, "#include <common>", PAINT_NOISE);
        f = swap(f, "#include <color_fragment>", `#include <color_fragment>${walls(logs)}`);
        // no wood grain and no mirror in the panes: only the high tier has them
        f = f.replace("diffuseColor.rgb *= 1.0 + timber * fade *", "diffuseColor.rgb *= 1.0 + 0.0 *");
        f = swap(f, "hemisphereLights[0].skyColor * 2.2", PLAIN_AIR);
        sh.fragmentShader = f.replace("float reflection = glass", "float reflection = 0.0 * glass");
      },
      logs ? "logs" : "walls",
    );
  };

/** Snow on a roof is the snow on the ground, a little cleaner; tin and shingle get the walls' two coats. */
const ROOF = `
{
  float hi = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), lo = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
  float white = smoothstep(0.4, 0.55, lo) * (1.0 - smoothstep(0.12, 0.25, hi - lo));
  float coat = paintLay(vGWPos * vec3(0.23, 0.5, 0.23)) * 0.65 + paintLay(vGWPos * vec3(0.8, 0.9, 0.8) + 5.0) * 0.35;
  vec3 snow = mix(vec3(0.90, 0.94, 0.965), vec3(1.03, 1.02, 0.99), paintCut(coat, 0.46));
  vec3 bare = mix(vec3(0.86, 0.91, 0.97), vec3(1.12, 1.05, 0.95), paintCut(coat, 0.5));
  diffuseColor.rgb *= mix(bare, snow, white);
}`;

export function paintedRoofs(m: THREE.MeshLambertMaterial): void {
  repaint(
    m,
    (sh) => {
      const f = swap(sh.fragmentShader, "#include <common>", PAINT_NOISE);
      sh.fragmentShader = swap(f, "#include <color_fragment>", `#include <color_fragment>${ROOF}`);
    },
    "roofs",
  );
}

export const roofSnow = (today: { color: THREE.Color; shade: THREE.Color; depth: number | null }) => ({
  ...today,
  color: new THREE.Color().setRGB(0.88, 0.875, 0.845),
  shade: new THREE.Color().setRGB(0.6, 0.66, 0.7),
});

/** Long strokes laid the way the plough drove, in two greys and a trace of sand. */
const ROAD = `
{
  float along = nz(vec2(ax / 3.4, v / 23.0)) * 0.6 + nz(vec2(ax / 1.3, v / 9.0) + 0.4) * 0.4;
  float broad = nz(wp / 21.0);
  vec3 lay = mix(vec3(0.87, 0.91, 0.94), vec3(1.0), smoothstep(0.43, 0.48, along));
  lay = mix(lay, vec3(1.12, 1.09, 1.01), smoothstep(0.55, 0.60, along * 0.8 + broad * 0.2));
  float l = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
  diffuseColor.rgb = mix(vec3(l) * vec3(1.02, 1.0, 0.965), diffuseColor.rgb, 0.7) * lay;
  // seen on edge a far road falls apart into dots, so it pales from 8 pixels wide to 3
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.90, 0.92), smoothstep(0.25, 0.6, fwidth(vR.x)));
}
#include <color_fragment>`;

export function paintedRoads(m: THREE.MeshLambertMaterial): void {
  repaint(
    m,
    (sh) => {
      let f = swap(sh.fragmentShader, "#include <color_fragment>", ROAD);
      f = swap(f, "* gro * 0.1", "* gro * 0.0");
      sh.fragmentShader = swap(f, "float sh = clamp(", "float sh = 0.0 * clamp(");
    },
    "roads",
  );
}
