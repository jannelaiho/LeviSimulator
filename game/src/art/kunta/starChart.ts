import * as THREE from "three";
import { BRIGHT_STARS, equatorial } from "../../world/heavens";
import { rng } from "../../world/util";

const W = 512;
const H = 128;
const FAINT = 260;
const FAINT_SIZE = 0.75;
const MARGIN = 0.012;

/** Every cell of the celestial sphere (right ascension by declination) names the one star that may cover it: its direction, and its size in pen widths. */
export function starChart(): THREE.DataTexture {
  const data = new Float32Array(W * H * 4);
  const cell = new THREE.Vector3(),
    star = new THREE.Vector3(),
    taken = new THREE.Vector3();
  const put = (size: number): void => {
    const dec = Math.asin(star.z);
    const row = Math.floor((dec / Math.PI + 0.5) * H);
    for (let y = Math.max(0, row - 1); y <= Math.min(H - 1, row + 1); y++) {
      const mid = ((y + 0.5) / H - 0.5) * Math.PI;
      for (let x = 0; x < W; x++) {
        cell.set(Math.cos(mid) * Math.cos(((x + 0.5) / W) * Math.PI * 2), Math.cos(mid) * Math.sin(((x + 0.5) / W) * Math.PI * 2), Math.sin(mid));
        const reach = Math.hypot(Math.PI / H / 2, (Math.PI / W) * Math.cos(mid)) + MARGIN;
        const i = (y * W + x) * 4;
        const away = cell.distanceTo(star);
        if (away > reach || (data[i + 3] > 0 && away > cell.distanceTo(taken.fromArray(data, i)))) continue;
        star.toArray(data, i);
        data[i + 3] = size;
      }
    }
  };
  for (const [ra, dec, mag] of BRIGHT_STARS) {
    equatorial(ra, dec, star);
    put(mag < 1 ? 2.1 : mag < 2.6 ? 1.6 : 1.15);
  }
  const r = rng(11);
  for (let i = 0; i < FAINT; i++) {
    const z = r() * 2 - 1,
      a = r() * Math.PI * 2;
    star.set(Math.cos(a) * Math.sqrt(1 - z * z), Math.sin(a) * Math.sqrt(1 - z * z), z);
    put(FAINT_SIZE);
  }
  const chart = new THREE.DataTexture(Uint16Array.from(data, THREE.DataUtils.toHalfFloat), W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  chart.wrapS = THREE.RepeatWrapping;
  chart.needsUpdate = true;
  return chart;
}

/** `d` is a direction among the stars, `px` the angle of one pixel: how much of the pixel a star covers. */
export const STARS_GLSL = `
uniform sampler2D tStars;
uniform mat3 uTurn;
float starAt( vec3 d, float px, float pen ) {
  vec3 e = d * uTurn;
  vec4 s = texelFetch( tStars, ivec2( mod( atan( e.y, e.x ) / 6.28318 + 1.0, 1.0 ) * ${W}.0, min( ( asin( clamp( e.z, -1.0, 1.0 ) ) / 3.14159 + 0.5 ) * ${H}.0, ${H - 1}.0 ) ), 0 );
  return s.w > 0.0 ? 1.0 - smoothstep( s.w * pen, s.w * pen + 1.0, distance( e, s.xyz ) / px ) : 0.0;
}
`;
