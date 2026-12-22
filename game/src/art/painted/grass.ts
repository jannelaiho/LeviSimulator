import * as THREE from "three";
import { rng } from "../../world/util";
import { repaint } from "./tag";

const STRAW = ["#a8894f", "#b99d66", "#8b7143", "#7a5140"].map((c) => new THREE.Color(c));
const HEAD = new THREE.Color("#6f5238");

/** Last summer's hay and a willow shoot or two, bent the way the winter has mostly blown. */
function clump(): THREE.BufferGeometry {
  const r = rng(77);
  const pos: number[] = [],
    col: number[] = [],
    nor: number[] = [];
  const tri = (a: number[], b: number[], c: number[], tone: THREE.Color) => {
    pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) {
      col.push(tone.r, tone.g, tone.b);
      nor.push(0, 1, 0);
    }
  };
  for (let i = 0; i < 14; i++) {
    const a = r() * 6.28,
      out = r() * 0.15,
      h = 0.16 + r() * r() * 0.42,
      lean = 0.08 + r() * 0.26;
    const x = Math.cos(a) * out,
      z = Math.sin(a) * out;
    const tx = x + Math.cos(a + r()) * lean + 0.1,
      tz = z + Math.sin(a + r()) * lean;
    const px = Math.sin(a) * 0.008,
      pz = -Math.cos(a) * 0.008;
    const mx = x * 0.6 + tx * 0.4,
      mz = z * 0.6 + tz * 0.4;
    const tone = STRAW[Math.floor(r() * 4)];
    tri([x - px, -0.05, z - pz], [x + px, -0.05, z + pz], [mx, h * 0.7, mz], tone);
    tri([mx - px * 0.8, h * 0.6, mz - pz * 0.8], [mx + px * 0.8, h * 0.6, mz + pz * 0.8], [tx, h, tz], tone);
    if (h < 0.34) continue;
    const dx = (tx - mx) * 0.35,
      dz = (tz - mz) * 0.35;
    tri([tx - px * 1.6, h * 0.97, tz - pz * 1.6], [tx + px * 1.6, h * 0.99, tz + pz * 1.6], [tx + dx, h * 1.12, tz + dz], HEAD);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/** Straws sink into the snow with distance, so none of them pops up when the ground around the player is planted anew. */
const SWAY = `#include <begin_vertex>
{
  vec2 at = instanceMatrix[3].xz;
  float blow = min(length(uWind.xy), 2.4);
  vec2 way = uWind.xy / max(length(uWind.xy), 0.01);
  float gust = 0.55 + 0.45 * sin(uWind.z * 0.6 - dot(at, way) * 0.12);
  float shiver = sin(uWind.z * 3.1 + dot(at, vec2(1.7, 2.3)) + position.x * 9.0);
  mat2 turn = mat2(normalize(instanceMatrix[0].xz), normalize(instanceMatrix[2].xz));
  transformed.xz += (way * turn) * position.y * position.y * gust * (0.5 + 0.24 * shiver) * (0.35 + 0.75 * blow);
  transformed.y -= 0.8 * smoothstep(28.0, 38.0, distance(at, cameraPosition.xz));
}`;

export function dryGrass() {
  const wind = { value: new THREE.Vector3(0.6, 0.3, 0) };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  repaint(material, (sh) => {
    sh.uniforms.uWind = wind;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform vec3 uWind;").replace("#include <begin_vertex>", SWAY);
  });
  return { geometry: clump(), material, wind };
}
