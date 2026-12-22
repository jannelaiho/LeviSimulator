export const ANIME_ROOM_GLSL = `
vec3 animeRoom( vec3 albedo, vec3 sky ) {
  float hi = max( sky.r, max( sky.g, sky.b ) );
  vec3 tint = mix( sky / max( hi, 1e-3 ), vec3( 0.52, 0.74, 0.84 ), 0.36 );
  return vec3( 0.004, 0.006, 0.008 ) + ( albedo + 0.014 ) * tint * ( 0.21 + 0.1 * min( hi, 2.4 ) );
}
// view space: a hanging lamp cuts a cone out of the dark, a low fire a ball
vec3 animeLamp( vec3 color, float reach, vec3 at, vec3 to ) {
  vec3 up = ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
  float s = max( color.r, max( color.g, color.b ) );
  float lampY = dot( at, up ) + cameraPosition.y;
  float below = dot( to, up );
  float side = length( to - up * below );
  float hang = below * reach * 0.27 / max( lampY, 1.0 ) - side;
  float ball = reach * 0.27 + s * 0.05 - length( to );
  float edge = lampY < 1.9 ? ball : hang;
  float k = smoothstep( 0.0, 0.05, edge ) * 3.4 * s / ( s + 0.8 );
  return mix( color / max( s, 1e-4 ), vec3( 1.0 ), 0.3 ) * k;
}
// crossing pools stay one tone instead of adding up; dark paint is lifted, or a black floor would swallow its pool
vec3 animeLit( vec3 lit, vec3 albedo ) {
  vec3 k = lit / max( albedo, vec3( 0.004 ) );
  k *= min( 1.0, 1.0 / max( max( k.r, max( k.g, k.b ) ), 1e-4 ) );
  float hi = max( albedo.r, max( albedo.g, albedo.b ) );
  return k * ( albedo * ( 1.0 + 2.1 * ( 1.0 - smoothstep( 0.03, 0.42, hi ) ) ) + 0.045 * ( 1.0 - smoothstep( 0.0, 0.2, hi ) ) );
}
`;
