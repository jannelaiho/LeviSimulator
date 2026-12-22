import * as THREE from "three";
import { skylineSlope } from "../world/skyline";
import type { ArtSkyFrame } from "./hooks";

const GAME_DISC_R = 0.0215;
/** On the days the sun only shows its edge, the game's own disc climbs from one radius under the land to 0.9 over it. A flat drawn disc shows all of that, so it stops at half. */
const EDGE_CLIMB = 1.1 / 1.9;

const LIFT_ENDS = 0.3;

/** Where a style draws its own sun of `radius` (radians): `out` gets the azimuth, the height of the sun's middle, how much of the height of the style's own land to add to that, and how clearly the sun shows. */
export function placeSun(sky: ArtSkyFrame, radius: number, out: THREE.Vector4): void {
  const amount: number = sky.uniforms.uSunAmt?.value ?? 0;
  if (amount <= 0) {
    out.w = 0;
    return;
  }
  const dir = sky.uniforms.uSunDir.value as THREE.Vector3;
  const flat = Math.hypot(dir.x, dir.z) || 1;
  const x = dir.x / flat,
    z = dir.z / flat,
    slope = dir.y / flat;
  const azimuth = Math.atan2(x, -z);
  if (sky.sun > 0) {
    const height = Math.atan(slope);
    out.set(azimuth, height, 1 - THREE.MathUtils.smoothstep(height, 0, LIFT_ENDS), Math.min(1, amount / sky.sun));
    return;
  }
  const eye = sky.group.position;
  const over = slope - skylineSlope(eye.x, eye.y, eye.z, x, z);
  out.set(azimuth, radius * ((over / GAME_DISC_R + 1) * EDGE_CLIMB - 1), 1, amount);
}

/** `sunShown` is 0 behind heavy cloud and 1 in the clear. `toSun` is the angle from the view ray `d` to the middle of the sun; `land` is the height of the land the style draws under it, in radians. */
export const SUN_GLSL = `
float sunShown( vec4 sun ) { return smoothstep( 0.1, 0.3, sun.w ); }
float toSun( vec3 d, vec4 sun, float land ) {
  float el = sun.y + land * sun.z;
  return acos( clamp( dot( d, vec3( cos( el ) * sin( sun.x ), sin( el ), -cos( el ) * cos( sun.x ) ) ), -1.0, 1.0 ) );
}
`;
