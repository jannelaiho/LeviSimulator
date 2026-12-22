export const CLAY_RUNS = `
float runH( float n ) { return fract( sin( n * 127.1 + 3.7 ) * 43758.5453 ); }
float glazeRun( float x, float seed ) {
  float best = 0.0, c = floor( x );
  for ( int i = -1; i <= 1; i++ ) {
    float g = c + float( i ), h = runH( g + seed ), w = 0.42 + 0.4 * runH( g + seed + 5.3 );
    float q = ( x - g - 0.5 - ( runH( g + seed + 9.1 ) - 0.5 ) * 0.5 ) / w;
    best = max( best, ( 0.12 + h * h * 0.88 ) * sqrt( max( 0.0, 1.0 - q * q ) ) );
  }
  return best;
}
`;

export const CLAY_SKY = `
{
  float az = atan( d.z, d.x );
  float day = smoothstep( 0.03, 0.2, dot( uHorizon, vec3( 0.3333 ) ) );
  float mottle = vnoise( vec2( az * 14.0, d.y * 9.0 ) ) * 0.65 + vnoise( vec2( az * 46.0, d.y * 31.0 ) ) * 0.35;
  vec3 ash = mix( vec3( 0.012, 0.016, 0.02 ), vec3( 0.36, 0.385, 0.33 ), day );
  vec3 iron = mix( vec3( 0.004, 0.0045, 0.006 ), vec3( 0.105, 0.115, 0.1 ), day );
  col = ash * mix( 0.82, 1.12, mottle ) * mix( 1.18, 0.9, smoothstep( 0.0, 0.5, d.y ) );
  // a darker glaze poured over the rim of the sky and stopped by the kiln
  float reach = 0.42 - glazeRun( az * 6.5, 2.0 ) * 0.27 - glazeRun( az * 15.0, 31.0 ) * 0.05;
  float over = smoothstep( reach - 0.004, reach + 0.004, d.y );
  float bead = smoothstep( reach + 0.05, reach, d.y ) * over;
  vec3 pour = iron * mix( 0.8, 1.35, vnoise( vec2( az * 60.0, d.y * 3.0 ) ) );
  col = mix( col, pour * ( 1.0 - 0.45 * bead ), over );
  col += vec3( 0.2, 0.2, 0.18 ) * day * over * smoothstep( 0.012, 0.0, abs( d.y - reach - 0.022 ) ) * 0.5;
  for ( int i = 3; i >= 0; i-- ) {
    float fi = float( 3 - i );
    float h = mix( 0.15, 0.055, fi / 3.0 ) * ( 0.35 + 0.65 * smoothstep( 0.2, 0.8, fell( az * 0.8, 1.7 + fi * 3.9 ) ) );
    float m = 1.0 - smoothstep( h - 0.0008, h + 0.0008, d.y );
    float grain = vnoise( vec2( az * 300.0, d.y * 60.0 ) );
    vec3 body = vec3( 0.2, 0.078, 0.04 ) * mix( 0.75, 1.2, grain ) * mix( 0.9, 0.6, fi / 3.0 );
    float line = h * ( 0.88 - 0.6 * glazeRun( az * ( 16.0 + fi * 5.0 ), fi * 17.0 ) );
    float snow = smoothstep( line - 0.001, line + 0.001, d.y );
    vec3 tin = vec3( 0.6, 0.595, 0.54 ) * mix( 0.8, 1.06, vnoise( vec2( az * 40.0, d.y * 90.0 ) ) ) * ( 1.0 - 0.35 * smoothstep( line + 0.006, line, d.y ) );
    vec3 slab = mix( body, tin, snow ) * mix( 0.045, 0.85, day );
    col = mix( col, slab, m );
  }
  col += vec3( 0.95, 0.94, 0.85 ) * uMoonAmt * ( 1.0 - day ) * smoothstep( 0.99955, 0.9997, dot( d, uMoonDir ) ) * 0.8;
  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  return;
}
`;

export const CLAY_AURORA = `
  // copper glaze let run down the night
  float sheet = floor( vIdx + 0.5 );
  float slow = floor( t * 2.0 ) * 0.004;
  float low = 0.93 - 0.72 * glazeRun( u * 34.0 + slow, sheet * 19.0 ) - 0.1 * glazeRun( u * 90.0, sheet * 7.0 );
  float body2 = smoothstep( low - 0.006, low + 0.006, v );
  float bead2 = smoothstep( low + 0.1, low, v ) * body2;
  float fade = 1.0 - smoothstep( 0.7, 1.0, v );
  float ends2 = smoothstep( 0.0, 0.1, u ) * smoothstep( 1.0, 0.9, u );
  vec3 cu = mix( vec3( 0.045, 0.62, 0.35 ), vec3( 0.3, 1.7, 1.05 ), bead2 );
  gl_FragColor = vec4( cu * body2 * fade * ends2 * min( uStrength, 1.2 ), 1.0 );
  #include <colorspace_fragment>
  return;
`;
