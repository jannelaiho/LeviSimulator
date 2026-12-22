/** The drawn sky and what the weather does to the view. Uses hash, vn, dry and the uniforms of mangaPass.ts. */
export const SKY_INK = `
float ripple( float a, float s ) { return 0.5 * sin( a * 3.0 + s ) + 0.3 * sin( a * 7.0 + s * 2.3 ) + 0.2 * sin( a * 15.0 + s * 4.1 ); }

// noise that closes on itself after n cells in x, so a stroke drawn along the azimuth has no seam in the south
float ring( vec2 p, float n ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  float a = mod( i.x, n ), b = mod( i.x + 1.0, n );
  return mix( mix( hash( vec2( a, i.y ) ), hash( vec2( b, i.y ) ), f.x ), mix( hash( vec2( a, i.y + 1.0 ) ), hash( vec2( b, i.y + 1.0 ) ), f.x ), f.y ); }
float pull( vec2 q, float cov ) {
  if ( cov <= 0.0 ) return 0.0;
  if ( cov >= 1.0 ) return 1.0;
  float t = q.x / 6.2831853;
  float n = 0.62 * ring( vec2( t * 36.0, q.y * 150.0 ), 36.0 ) + 0.38 * ring( vec2( t * 182.0 + 7.0, q.y * 400.0 ), 182.0 );
  return smoothstep( -0.05, 0.05, n - 0.86 + 0.8 * cov );
}

// Levi: one broad bald hump, forest up to the tree line, pistes cut straight down through it
float hill( float el, float az, float px, float sky ) {
  float farTop = 0.03 + 0.012 * ripple( az, 2.0 );
  if ( abs( el - farTop ) < px * 1.1 && sin( az * 31.0 ) > -0.7 ) sky = 1.0;
  else if ( el < farTop ) sky = 0.0;
  float x = az - 0.95;
  x = mod( x + 3.14159, 6.28318 ) - 3.14159;
  float hump = 0.135 * exp( -pow( abs( x ) / 0.85, 2.6 ) );
  float x2 = mod( az + 2.0 + 3.14159, 6.28318 ) - 3.14159;
  hump = max( hump, 0.075 * exp( -pow( abs( x2 ) / 0.7, 2.4 ) ) ) + 0.003 * ripple( az * 2.0, 1.0 ) * smoothstep( 0.004, 0.03, hump );
  if ( el > hump ) return sky;
  float tree = hump * 0.74 + 0.006 * vn( vec2( az * 160.0, 1.0 ) ) + 0.012 * ripple( az * 3.0, 5.0 );
  if ( el > tree ) return hump - el < px * 1.6 ? 1.0 : 0.0;
  float ink = 1.0;
  for ( int i = 0; i < 9; i++ ) {
    float fi = float( i );
    float c = 0.95 + ( fi - 4.0 ) * 0.17 + 0.05 * sin( fi * 9.0 ) + ( tree - el ) * 1.7 * sin( fi * 4.7 );
    float w = 0.008 + 0.012 * hash( vec2( fi, 2.0 ) ) + ( tree - el ) * 0.09;
    float e = abs( mod( az - c + 3.14159, 6.28318 ) - 3.14159 ) - w + 0.004 * vn( vec2( el * 500.0, fi ) );
    if ( e < 0.0 ) ink = 0.0;
  }
  return ink;
}

float cloudAt( vec3 d ) {
  vec2 p = d.xz / ( max( d.y, 0.0 ) + 0.16 ) * 0.7 + uDrift;
  float n = 0.6 * vn( p ) + 0.28 * vn( p * 2.1 + 17.1 ) + 0.12 * vn( p * 4.6 + 9.2 );
  float th = mix( 0.8, 0.22, uAir.x );
  return smoothstep( th, th + 0.22, n ) * smoothstep( 0.0, 0.25, uAir.x );
}

float airInk( vec3 d, float el, float az, float px ) {
  float cloud = cloudAt( d );
  vec2 q = vec2( az, el );
  float high = smoothstep( 0.0, 0.75, el );
  // by day cloud is what darkens the sky; near the horizon the page stays open, which is where snowfall swallows things
  float day = 0.32 * smoothstep( 0.3, 0.95, el ) * ( 1.0 - uAir.x );
  day = max( day, cloud * smoothstep( 0.05, 0.4, el ) * mix( 0.5, 0.86, uAir.y ) );
  // night is pulled down from the zenith, one stroke over the other
  float ink = pull( q, max( day, clamp( uNight * 2.3 - 1.25 * ( 1.0 - high ), 0.0, 1.0 ) ) );
  if ( uNight > 0.55 ) {
    float open = 1.0 - max( cloud, uAir.y );
    vec2 sp = d.xz / ( d.y + 0.4 ) * 13.0, c = floor( sp ), f = fract( sp ) - 0.5;
    float h = hash( c + 7.1 );
    f -= ( vec2( hash( c + 1.3 ), hash( c + 5.9 ) ) - 0.5 ) * 0.7;
    float dot_ = max( 0.018 + 0.03 * h * h * h, px * 21.0 / ( d.y + 0.4 ) );
    if ( h > 1.0 - 0.26 * open * smoothstep( 0.55, 1.0, uNight ) && el > 0.13 && length( f ) < dot_ ) ink = 0.0;
    float moon = acos( clamp( dot( d, vec3( 0.6352, 0.4388, 0.6352 ) ), -1.0, 1.0 ) );
    if ( moon < 0.042 + 0.002 * ripple( az * 9.0, el * 30.0 ) ) ink = pull( q, max( cloud, uAir.y ) );
    // the aurora is two pulls of a wide, nearly dry brush; a weak one leaves only the last few bristles
    float gain = uAir.w * smoothstep( 0.55, 1.0, uNight );
    for ( int i = 0; i < 2; i++ ) {
      if ( gain < 0.02 ) break;
      float fi = float( i ), t = uTime * 0.02 + fi * 2.3;
      float a = az - 0.1 + fi * 0.5;
      float mid = 0.52 + fi * 0.26 + 0.17 * sin( a * 1.5 + t ) + 0.06 * sin( a * 4.2 - t );
      float half_ = ( 0.13 - 0.04 * fi ) * ( 0.75 + 0.35 * sin( a * 2.1 + 1.0 + fi ) ) * mix( 0.6, 1.1, gain );
      float v = ( el - mid ) / half_;
      if ( abs( v ) > 1.0 ) continue;
      float run = smoothstep( -1.7, -1.35, a ) * smoothstep( 1.9, 0.2, a );
      float bristle = 0.65 * vn( vec2( a * 1.6 + fi * 9.0, v * 24.0 ) ) + 0.35 * vn( vec2( a * 9.0, v * 61.0 + 3.0 ) );
      if ( bristle < ( 0.13 * smoothstep( 0.0, 0.25, run ) + 0.65 * run * ( 1.0 - 0.45 * v * v ) ) * smoothstep( 0.0, 0.55, gain ) ) ink = 0.0;
    }
    // low cloud is lit from below by the village and the piste lamps
    float under = uAir.x * uNight * smoothstep( 0.62, 0.1, el ) * ( 0.25 + 0.55 * cloud ) * ( 1.0 - 0.8 * uAir.y );
    ink = min( ink, 1.0 - pull( q + vec2( 1.0, 3.0 ), under ) );
  }
  if ( uAir.z > 0.0 ) {
    // a storm tears the ink open along the wind
    vec2 w = vec2( az - uTime * 0.35, el + 0.22 * sin( az ) );
    float gust = ring( vec2( w.x / 6.2831853 * 14.0, w.y * 7.0 ), 14.0 );
    ink = min( ink, 1.0 - pull( w, uAir.z * mix( 0.35, 0.95, gust ) ) );
  }
  return ink;
}

float skyInk( vec3 d, float px, vec4 mark ) {
  // whatever glows over the sky is paper
  if ( max( mark.r, max( mark.g, mark.b ) ) > 0.35 ) return 0.0;
  float el = asin( clamp( d.y, -1.0, 1.0 ) ), az = atan( d.x, -d.z );
  float ink = airInk( d, el, az, px );
  float gone = smoothstep( 0.15, 0.7, uFog * 2500.0 );
  return gone >= 1.0 ? ink : mix( hill( el, az, px, ink ), ink, pull( vec2( az, el ), gone ) );
}

// falling snow hides the distance: strokes of sky close over it
float weatherInk( float ink, vec3 d, float dist, vec2 pg, float px ) {
  float near = dist * uFog;
  if ( uAir.z > 0.0 ) near *= 1.0 + uAir.z * 1.6 * ( vn( vec2( pg.x * 0.004 - uTime * 1.6, pg.y * 0.016 + pg.x * 0.002 ) ) - 0.35 );
  float k = smoothstep( 0.22, 0.95, near );
  if ( k <= 0.0 ) return ink;
  return mix( ink, airInk( d, asin( clamp( d.y, -1.0, 1.0 ) ), atan( d.x, -d.z ), px ), dry( pg, k ) );
}
`;
