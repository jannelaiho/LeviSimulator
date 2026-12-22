import * as THREE from "three";

/** Three crossed cards; the vertex colour carries the place on the card, the shader draws the fire. */
export function realFlame(r: number, h: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const rows = 5;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI;
    const base = pos.length / 3;
    for (let j = 0; j <= rows; j++)
      for (const s of [-1, 1]) {
        pos.push(Math.cos(a) * s * r * 1.35, (j / rows) * h * 1.5 - h * 0.05, Math.sin(a) * s * r * 1.35);
        col.push((s + 1) / 2, j / rows, k / 3);
      }
    for (let j = 0; j < rows; j++) {
      const o = base + j * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const PARS = `
uniform float uTime;
float flHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 7.0); }
float flNoise(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(flHash(i), flHash(i + vec2(1, 0)), f.x), mix(flHash(i + vec2(0, 1)), flHash(i + vec2(1, 1)), f.x), f.y); }
`;
const FIRE = `
{
  float x = vColor.r * 2.0 - 1.0, v = vColor.g, k = vColor.b * 40.0;
  float t = mod(uTime, 500.0) * 1.7;
  float n = flNoise(vec2(x * 2.2 + k, v * 2.6 - t)) * 0.6 + flNoise(vec2(x * 5.0 + k, v * 6.0 - t * 1.9)) * 0.4;
  float w = 0.75 * pow(max(1.0 - v, 0.0), 0.75) * smoothstep(-0.1, 0.16, v) + 0.02;
  float d = abs(x + (n - 0.5) * (0.25 + v * 1.5));
  float body = smoothstep(w, w * 0.25, d) * smoothstep(0.95, 0.45, v + (0.55 - n) * 1.1);
  float heat = body * (1.0 - v * 0.75) * (0.55 + n * 0.75);
  diffuseColor.rgb = mix(vec3(1.0, 0.13, 0.012), vec3(1.0, 0.5, 0.13), smoothstep(0.15, 0.7, heat)) * heat * 5.0;
}
`;

export function patchFlame(m: THREE.MeshBasicMaterial): void {
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    before.call(m, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${PARS}`).replace("#include <color_fragment>", FIRE);
  };
}
