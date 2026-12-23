import * as THREE from "three";
import { calmMotion } from "../comfort/motion";

/** How much slower the lights move with calmer motion. */
export const CALM_LIGHTS = 0.25;
const RISE_S = 5;
const DAY_S = 86400;

const smooth = THREE.MathUtils.smoothstep;

/** Where the northern lights hang now. Friends start from the same clock, so they see nearly the same sky. */
export class NorthernLights {
  /** How far the low arc is out, how far the folded band is out, how tightly that band is folded, and the way it stands. */
  private readonly shape = new THREE.Vector4();
  readonly uniforms = { uLights: { value: this.shape }, uDrift: { value: (Date.now() / 1000) % DAY_S } };
  private strength = 0;

  update(dt: number, strength: number, cut = false): void {
    const drift = this.uniforms.uDrift;
    drift.value += dt * (calmMotion() ? CALM_LIGHTS : 1);
    this.strength += (strength - this.strength) * (cut ? 1 : 1 - Math.exp(-dt / RISE_S));
    const t = drift.value;
    this.shape.set(
      smooth(this.strength, 0.03, 0.3),
      smooth(this.strength, 0.38, 0.95),
      0.95 + 0.45 * Math.sin(t * 0.021) + 0.2 * Math.sin(t * 0.047 + 1),
      0.12 + 0.22 * Math.sin(t * 0.013 + 2),
    );
  }
}

/**
 * The band is the curve y^3 - fold * y = x laid over the sky, so one direction can meet it three times.
 * `band` gives the height of the foot (x), the place along the band (y) and how fast that place changes sideways (z).
 */
export const NORTHERN_LIGHTS_GLSL = `
uniform vec4 uLights;
uniform float uDrift;
float lightHash( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
float lightNoise( float x ) { float i = floor( x ), f = fract( x ); return mix( lightHash( i ), lightHash( i + 1.0 ), f * f * ( 3.0 - 2.0 * f ) ); }
float lightAz( float az, float from ) { return mod( az - from + 3.14159265, 6.2831853 ) - 3.14159265; }
bool band( int i, float a, out vec3 at ) {
  float x = a * 1.25, p = uLights.z, disc = 0.25 * x * x - p * p * p / 27.0, y;
  if ( disc > 0.0 ) {
    if ( i > 0 ) return false;
    float r = sqrt( disc ), u = 0.5 * x + r, v = 0.5 * x - r;
    y = sign( u ) * pow( abs( u ), 0.33333 ) + sign( v ) * pow( abs( v ), 0.33333 );
  } else {
    float m = 2.0 * sqrt( p / 3.0 );
    y = m * cos( ( acos( clamp( 3.0 * x / ( p * m ), -1.0, 1.0 ) ) - 6.2831853 * float( i ) ) / 3.0 );
  }
  at = vec3( 0.33 + 0.105 * y + 0.018 * sin( y * 5.0 + uDrift * 0.06 ), 3.0 * y + a, 3.75 / max( abs( 3.0 * y * y - p ), 0.02 ) + 1.0 );
  return true;
}
// where the band turns back it is seen edge-on, and dips, or the turn would stand in the sky as a straight upright edge
float turning( float spread ) { return smoothstep( 4.0, 36.0, spread ); }
vec3 arc( float a ) { return vec3( 0.185 - 0.05 * a * a + 0.012 * sin( a * 4.0 + uDrift * 0.03 ), a * 3.0 + 40.0, 3.0 ); }
`;
