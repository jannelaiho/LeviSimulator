/** Snow is bare paper. A few short pen strokes say that it is ground: they stay put, but always lie level to the reader. */
export const SNOW = `
float kuntaDash = 0.0;
{
  float kLum = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
  if ( kLum > 0.2 ) diffuseColor.rgb = vec3( 0.93 );
  vec2 fwd = normalize( wp - cameraPosition.xz + vec2( 1e-4 ) ), side = vec2( -fwd.y, fwd.x );
  float px = max( length( vec2( dFdx( dist ), dFdy( dist ) ) ), 1e-4 );
  vec2 cell = floor( wp / 2.7 );
  if ( kLum > 0.2 && dist < 55.0 && hsh( cell + 3.1 ) > 0.62 ) {
    vec2 p = wp - ( cell + 0.3 + 0.4 * vec2( hsh( cell ), hsh( cell + 7.7 ) ) ) * 2.7;
    float along = dot( p, side ), across = dot( p, fwd ), len = 0.16 + 0.22 * hsh( cell + 1.9 );
    float first = ( 1.0 - smoothstep( 0.5, 1.5, abs( across - 0.05 * sin( along * 5.0 ) ) / px ) ) * step( abs( along ), len );
    float second = ( 1.0 - smoothstep( 0.5, 1.5, abs( across + 0.16 ) / px ) ) * step( abs( along - len * 1.1 ), len * 0.45 );
    kuntaDash = max( first, second );
  }
}
`;
