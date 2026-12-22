export const CLAY_SKY_PARS = `
float puff( vec2 p ) {
  float s = 0.0, a = 0.6;
  for ( int i = 0; i < 4; i++ ) { s += a * sqrt( abs( vnoise( p ) * 2.0 - 1.0 ) ); p = p * 2.1 + vec2( 3.7, 8.1 ); a *= 0.5; }
  return s;
}
float cottonField( vec2 p ) {
  float best = 0.0;
  vec2 c = floor( p );
  for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) {
    vec2 g = c + vec2( float( x ), float( y ) );
    if ( hash( g + 3.1 ) > 0.52 ) continue;
    vec2 o = g + 0.5 + ( vec2( hash( g ), hash( g + 7.7 ) ) - 0.5 ) * 0.7;
    vec2 d = ( p - o ) / vec2( 0.42 + 0.22 * hash( g + 1.9 ), 0.27 );
    best = max( best, 1.0 - length( d ) );
  }
  return best;
}
`;

export const CLAY_SKY = `
{
  float az = atan( d.z, d.x );
  vec2 sp = vec2( az * 3.0, d.y * 5.2 );
  // brushed backdrop paint on card
  float brush = vnoise( vec2( az * 9.0, d.y * 210.0 ) ) * 0.6 + vnoise( vec2( az * 40.0, d.y * 420.0 ) ) * 0.4;
  float day = smoothstep( 0.06, 0.22, uZenith.b );
  col = mix( uHorizon, uZenith, smoothstep( 0.0, 0.75, el ) );
  col = mix( col, mix( vec3( 0.98, 0.68, 0.46 ), mix( vec3( 0.42, 0.66, 0.66 ), vec3( 0.1, 0.32, 0.44 ), smoothstep( 0.2, 0.8, el ) ), smoothstep( 0.02, 0.24, el ) ), 0.85 * day );
  col *= 0.93 + 0.14 * brush;
  // paste-on felt fells
  for ( int i = 3; i >= 0; i-- ) {
    float fi = float( 3 - i );
    float h = mix( 0.135, 0.05, fi / 3.0 ) * ( 0.45 + 0.55 * fell( az, 1.7 + fi * 3.9 ) );
    float fz = ( vnoise( vec2( az * 420.0, fi ) ) - 0.5 ) * 0.003;
    float m = 1.0 - smoothstep( h + fz - 0.0012, h + fz + 0.0012, d.y );
    float sh = smoothstep( h + 0.02, h, d.y ) * ( 1.0 - m );
    vec3 felt = mix( mix( uHorizon, uZenith, 0.35 ), mix( uZenith * 0.55, vec3( 0.42, 0.55, 0.6 ), day * 0.75 ), 0.35 + 0.18 * fi );
    felt *= 0.86 + 0.28 * vnoise( vec2( az * 260.0, d.y * 900.0 ) );
    felt += vec3( 0.1, 0.1, 0.09 ) * day * smoothstep( h - 0.006, h, d.y );
    col *= 1.0 - 0.22 * sh;
    col = mix( col, felt, m );
  }
  // cotton-wool clouds glued to the backdrop
  float fluff = puff( sp * 5.0 );
  float cf = cottonField( sp * 1.25 + vec2( floor( uCloudOff.x * 60.0 ) / 60.0, 0.0 ) ) + ( fluff - 0.62 ) * 0.42;
  float up = cottonField( sp * 1.25 + vec2( floor( uCloudOff.x * 60.0 ) / 60.0, 0.07 ) ) + ( puff( sp * 5.0 + vec2( 0.0, 0.2 ) ) - 0.62 ) * 0.42;
  float cotton = smoothstep( 0.12, 0.24, cf ) * smoothstep( 0.1, 0.16, d.y ) * ( 1.0 - smoothstep( 0.62, 0.8, d.y ) );
  float cl = clamp( 0.62 + ( cf - up ) * 2.2 + ( fluff - 0.62 ) * 0.5, 0.25, 1.1 );
  float wantCloud = max( day, smoothstep( 0.05, 0.4, uCover ) );
  float shade = smoothstep( 0.0, 0.2, cottonField( sp * 1.25 + vec2( -0.05, 0.09 ) ) - 0.05 ) * smoothstep( 0.1, 0.16, d.y ) * ( 1.0 - smoothstep( 0.62, 0.8, d.y ) );
  col *= 1.0 - 0.12 * shade * wantCloud;
  col = mix( col, mix( mix( uCloudDark * 1.5, vec3( 0.62, 0.6, 0.66 ), day ), mix( uCloudLit, vec3( 1.15, 1.06, 0.96 ), day ), cl ), cotton * wantCloud );
  // the sun and the moon are balls of clay on a wire
  vec3 ball = uSunAmt > 0.02 ? uSunDir : uMoonDir;
  float R = uSunAmt > 0.02 ? 0.062 : 0.05;
  vec3 bx = normalize( cross( vec3( 0.0, 1.0, 0.0 ), ball ) ), by = cross( ball, bx );
  vec2 q = vec2( dot( d, bx ), dot( d, by ) ) / R;
  if ( dot( d, ball ) > 0.0 && uCover < 0.8 ) {
    float wire = ( 1.0 - smoothstep( 0.02, 0.05, abs( q.x ) ) ) * step( 0.0, q.y );
    col = mix( col, uZenith * 0.4, wire * 0.6 );
    float rr = length( q ) + ( vnoise( q * 2.0 + 5.0 ) - 0.5 ) * 0.09;
    float bm = 1.0 - smoothstep( 0.97, 1.0, rr );
    vec3 bn = normalize( vec3( q + ( vec2( vnoise( q * 3.0 ), vnoise( q * 3.0 + 9.0 ) ) - 0.5 ) * 0.5, sqrt( max( 0.0, 1.0 - min( rr * rr, 1.0 ) ) ) + 0.12 ) );
    float bl = 0.62 + 0.5 * dot( bn, normalize( vec3( -0.5, 0.6, 0.65 ) ) );
    vec3 bc = uSunAmt > 0.02 ? vec3( 1.5, 0.86, 0.16 ) : vec3( 0.86, 0.84, 0.72 ) * ( 1.0 - 0.25 * smoothstep( 0.55, 0.62, vnoise( q * 2.3 + 2.0 ) ) );
    col = mix( col, bc * bl, bm * ( uSunAmt > 0.02 ? 1.0 : uMoonAmt ) );
  }
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  return;
}
`;

export const CLAY_AURORA = `
  // strips of dyed tulle hung behind the set
  float strip = floor( u * 46.0 ), su = fract( u * 46.0 );
  float hang = 0.05 + 0.1 * h1( strip + vIdx * 9.0 );
  float len = 0.55 + 0.4 * h1( strip * 1.7 + vIdx * 3.0 );
  float inX = smoothstep( 0.0, 0.12, su ) * smoothstep( 1.0, 0.86, su );
  float inY = smoothstep( hang, hang + 0.015, v ) * ( 1.0 - smoothstep( len, len + 0.3, v ) );
  float weave = 0.82 + 0.18 * sin( v * 420.0 ) * sin( u * 2600.0 );
  float pleat = 0.55 + 0.45 * sin( su * 6.2832 * 1.5 + strip );
  vec3 dye = mix( vec3( 0.16, 0.86, 0.5 ), vec3( 0.1, 0.62, 0.72 ), smoothstep( 0.2, 0.55, v ) );
  dye = mix( dye, vec3( 0.62, 0.28, 0.72 ), smoothstep( 0.45, 0.9, v ) );
  float slow = 0.75 + 0.25 * sin( u * 9.0 - floor( t * 4.0 ) / 4.0 * 0.6 );
  float ends2 = smoothstep( 0.0, 0.1, u ) * smoothstep( 1.0, 0.9, u );
  gl_FragColor = vec4( dye * inX * inY * weave * ( 0.45 + 0.55 * pleat ) * slow * ends2 * min( uStrength, 1.2 ) * 0.62, 1.0 );
  #include <colorspace_fragment>
  return;
`;
