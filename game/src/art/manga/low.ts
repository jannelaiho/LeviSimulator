import { CAST_GLSL } from "../castMap";

/**
 * The ink pass on Low graphics and phones. The full pass reads depth about 40 times a pixel; this one takes the lines and
 * the lie of the ground from the same 8 readings. A phone picture is half as tall, so lines thin out and small marks stop sooner.
 */
export const LOW_INK = `
${CAST_GLSL}
float viewReach( float dist ) { return dist * clamp( 720.0 / uRes.y, 1.0, 2.0 ); }

vec3 viewAt( vec2 uv, float w ) { return vec3( ( texel( uv ) * 2.0 - 1.0 ) * uProj.xy, -1.0 ) / w; }

void lowGap( float w0, float a, float b, vec2 dir, inout float heavy, inout float thin, inout vec3 lit ) {
  float gap = smoothstep( 0.03, 0.09, ( w0 * 2.0 - a - b ) / max( w0, max( a, b ) ) );
  vec2 away = a <= b ? dir : -dir;
  float side = dot( away, -uLight );
  heavy += gap * smoothstep( -0.1, 0.7, side );
  thin += gap;
  float bright = gap * smoothstep( 0.1, 0.6, -side );
  if ( bright > lit.z ) lit = vec3( away, bright );
}

// xyz as in contour(), w: 1 where the surface lies flat
vec4 lowContour( float w0, float dist ) {
  float reach = viewReach( dist );
  float near = 1.0 - smoothstep( 3.0, 60.0, reach );
  float wob = 0.75 + 0.6 * vn( vUv * uRes / uS * 0.03 );
  float r = max( 1.1, uRes.y / 900.0 * wob * mix( 1.0, 4.2, near ) );
  vec2 x = vec2( max( 1.0, r * 0.45 ) / uRes.x, 0.0 ), y = vec2( 0.0, max( 1.0, r * 0.45 ) / uRes.y );
  vec2 p = 0.7071 * r / uRes, q = vec2( p.x, -p.y );
  float e = invZ( gUv + x ), w = invZ( gUv - x ), n = invZ( gUv + y ), s = invZ( gUv - y );
  float heavy = 0.0, thin = 0.0, far = 0.0;
  vec3 lit = vec3( 0.0 );
  lowGap( w0, e, w, vec2( 1.0, 0.0 ), heavy, thin, lit );
  lowGap( w0, n, s, vec2( 0.0, 1.0 ), heavy, thin, lit );
  lowGap( w0, invZ( gUv + p ), invZ( gUv - p ), vec2( 0.7071 ), heavy, far, lit );
  lowGap( w0, invZ( gUv + q ), invZ( gUv - q ), vec2( 0.7071, -0.7071 ), heavy, far, lit );
  if ( lit.z > 0.0 ) lit.z *= darkAt( gUv + lit.xy * 2.0 * r / uRes );

  vec3 at0 = viewAt( gUv, w0 );
  vec3 across = abs( e - w0 ) < abs( w - w0 ) ? viewAt( gUv + x, e ) - at0 : at0 - viewAt( gUv - x, w );
  vec3 up = abs( n - w0 ) < abs( s - w0 ) ? viewAt( gUv + y, n ) - at0 : at0 - viewAt( gUv - y, s );
  vec3 face = cross( across, up );
  float flat_ = step( 0.6, abs( ( mat3( uCam ) * face ).y ) / max( length( face ), 1e-9 ) );

  float fade = 1.0 - 0.9 * smoothstep( 40.0, 180.0, reach ), small = 1.0 - smoothstep( 18.0, 60.0, reach );
  return vec4( smoothstep( 0.2, 1.0, heavy ) * fade, smoothstep( 0.2, 0.8, thin ) * small, smoothstep( 0.1, 0.4, lit.z ) * fade, flat_ );
}

// the shadow a thing throws on snow: the flat middle tone that shaded snow has, paler in bad weather
float lowCast( vec4 g, vec3 v, float dist ) {
  bool drawn = abs( g.a - 0.35 ) < 0.012;
  float mn = min( g.r, min( g.g, g.b ) );
  if ( uOutdoor < 0.5 || uNight > 0.5 || ( drawn ? g.g < 0.5 : g.a < 0.35 || mn < 0.45 ) ) return 0.0;
  float cut = castShade( uCamPos + mat3( uCam ) * ( v * dist ), dist );
  return cut * 0.5 * ( 1.0 - uNight ) * mix( 1.0, 0.3, smoothstep( 0.2, 0.8, uAir.x ) ) * ( 1.0 - step( 90.0, dist ) );
}
`;

/** Goes in the printing pass: a lone dot darker than all around it, or the end of a dash two pixels long, is dirt on a phone. */
export const LOW_SPECKS = `
float round_ = max( max( a, b ), max( c, d ) );
if ( m - round_ > 0.4 ) {
  float beside = 0.25 * ( texture2D( tInk, vUv + vec2( t.x, 0.0 ) ).r + texture2D( tInk, vUv - vec2( t.x, 0.0 ) ).r
    + texture2D( tInk, vUv + vec2( 0.0, t.y ) ).r + texture2D( tInk, vUv - vec2( 0.0, t.y ) ).r );
  if ( beside - round_ < 0.3 ) m = beside;
}
`;
