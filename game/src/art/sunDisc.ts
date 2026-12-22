import type * as THREE from "three";
import { skylineSlope } from "../world/skyline";
import type { ArtSkyFrame } from "./hooks";

const GAME_DISC_R = 0.0215;
/** On the days the sun only shows its edge, the game's own disc climbs from one radius under the land to 0.9 over it. A flat drawn disc shows all of that, so it stops at half. */
const EDGE_CLIMB = 1.1 / 1.9;

/** Where a style draws its own sun of `radius` (radians): `out` gets the azimuth, the height of the land there, the height of the sun's middle over that land and how strongly the sun shows. */
export function placeSun(sky: ArtSkyFrame, radius: number, out: THREE.Vector4): void {
  const shown: number = sky.uniforms.uSunAmt?.value ?? 0;
  out.w = shown;
  if (shown <= 0) return;
  const dir = sky.uniforms.uSunDir.value as THREE.Vector3;
  const flat = Math.hypot(dir.x, dir.z) || 1;
  const x = dir.x / flat,
    z = dir.z / flat;
  const eye = sky.group.position;
  const land = skylineSlope(eye.x, eye.y, eye.z, x, z);
  const over = dir.y / flat - land;
  const edgeOnly = sky.sun <= 0;
  const rise = edgeOnly ? radius * ((over / GAME_DISC_R + 1) * EDGE_CLIMB - 1) : Math.atan(dir.y / flat) - Math.atan(land);
  out.set(Math.atan2(x, -z), Math.atan(land), rise, shown);
}

/** Angle from the view ray `d` to the middle of the sun. `sun` comes from `placeSun`; `land` is the height of the land the style draws under it, in radians. */
export const SUN_GLSL = `
float toSun( vec3 d, vec4 sun, float land ) {
  float el = max( land, sun.y ) + sun.z;
  return acos( clamp( dot( d, vec3( cos( el ) * sin( sun.x ), sin( el ), -cos( el ) * cos( sun.x ) ) ), -1.0, 1.0 ) );
}
`;
