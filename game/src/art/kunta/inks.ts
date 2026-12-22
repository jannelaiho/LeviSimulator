import * as THREE from "three";

/** Every colour in the picture is one of these, as in a strip coloured from a short list of numbered inks. */
export const INKS = {
  paper: "#f8f7f1",
  slush: "#cfd3cf",
  concrete: "#959b97",
  line: "#1f1e1d",
  brick: "#a8452f",
  rust: "#d2703a",
  ochre: "#dba638",
  butter: "#f2dc8c",
  corridor: "#93b59b",
  spruce: "#3f6b4f",
  workBlue: "#7fa3b8",
  navy: "#34506f",
  bark: "#73503a",
  putty: "#ddc9a3",
  wine: "#7c2f3c",
} as const;

const rgb = (hex: string): [number, number, number] => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
export const vec = (hex: string): THREE.Vector3 => new THREE.Vector3(...rgb(hex));
export const glsl = (hex: string): string =>
  `vec3( ${rgb(hex)
    .map((v) => v.toFixed(4))
    .join(", ")} )`;

const list = Object.values(INKS);
export const INK_GLSL = `
const vec3 KUNTA_INKS[ ${list.length} ] = vec3[ ${list.length} ]( ${list.map(glsl).join(", ")} );
vec3 kuntaInk( vec3 linear ) {
  vec3 c = pow( clamp( linear, 0.0, 1.0 ), vec3( 0.4545 ) );
  float g = dot( c, vec3( 0.3, 0.55, 0.15 ) );
  float best = 9.0;
  vec3 pick = c;
  for ( int i = 0; i < ${list.length}; i++ ) {
    vec3 k = KUNTA_INKS[ i ];
    float kg = dot( k, vec3( 0.3, 0.55, 0.15 ) );
    vec3 hue = ( c - g ) - ( k - kg );
    float d = ( g - kg ) * ( g - kg ) + 2.2 * dot( hue, hue );
    if ( d < best ) { best = d; pick = k; }
  }
  return pick;
}
`;
