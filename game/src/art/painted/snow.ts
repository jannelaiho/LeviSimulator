/** Snow as somebody would mix it: two or three close whites, and drift edges cut with the side of the brush. */
export const PAINTED_SNOW_F = `
{
  float hi = max(col.r, max(col.g, col.b)), lo = min(col.r, min(col.g, col.b));
  float white = smoothstep(0.26, 0.4, dot(col, vec3(0.3333))) * (1.0 - smoothstep(0.14, 0.3, hi - lo)) * (1.0 - lake * 0.5);
  vec2 wd = vec2(0.8, 0.6), wc = vec2(-0.6, 0.8);
  vec2 q = vec2(dot(wp, wd), dot(wp, wc));
  float broad = nz(q / vec2(47.0, 19.0) + 0.2) * 0.65 + nz(q / vec2(17.0, 7.0)) * 0.35;
  vec3 fresh = vec3(0.95, 0.94, 0.90), old = vec3(0.88, 0.90, 0.885), trod = vec3(0.79, 0.81, 0.79);
  vec3 paint = mix(old, fresh, smoothstep(0.42, 0.56, broad));
  float walked = clamp(max(smoothstep(0.02, 0.3, fpath), yt * 0.8) + village * 0.35, 0.0, 1.0) * off;
  float patchy = nz(wp / 9.0) * 0.7 + nz(wp / 2.6) * 0.3;
  paint = mix(paint, trod, walked * smoothstep(0.44, 0.52, patchy));
  float steps = smoothstep(0.66, 0.70, nz(wp / 0.33) * 0.7 + nz(wp / 1.5) * 0.3) * walked * nearF;
  paint = mix(paint, trod * 0.86, steps * 0.55);
  if (pcov > 0.0) paint = mix(paint, mix(vec3(0.91, 0.92, 0.90), vec3(0.96, 0.95, 0.91), smoothstep(0.45, 0.55, fract(dot(wp, vec2(-pdv.y, pdv.x)) / 4.6))), pcov);
  col = mix(col, paint, white);
  // a wind drift: long gentle back, short lee that falls into shade
  float ph = q.x / 5.2 + nz(q / vec2(16.0, 9.0)) * 3.2;
  float saw = fract(ph);
  float edge = smoothstep(0.80, 0.86, saw) * (1.0 - smoothstep(0.95, 1.0, saw));
  float where = smoothstep(0.5, 0.62, nz(q / vec2(29.0, 13.0) + 0.7)) * (1.0 - pcov) * (1.0 - rmask) * (1.0 - walked) * white * (1.0 - smoothstep(60.0, 200.0, dist));
  vec2 tilt = (vec2(nz(wp / 23.0 + 0.13), nz(wp / 23.0 + 0.61)) - 0.5) * 0.42 + (vec2(nz(wp / 6.0 + 0.37), nz(wp / 6.0 + 0.81)) - 0.5) * 0.12;
  surfN.xz = mix(surfN.xz, tilt * (1.0 - rmask) + wd * edge * where * 0.9, white);
}
`;

/** Low sun only grazes level snow, so lean the snow towards it: otherwise shade and light come out the same white. */
export const PAINTED_SNOW_NORMAL_F = `#if NUM_DIR_LIGHTS > 0
normal = normalize(normal + directionalLights[0].direction * 0.42 * uSnowDay);
#endif
`;
