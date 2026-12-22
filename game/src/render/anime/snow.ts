export const ANIME_SNOW_F = `
{
  // wipe the photographic mottling: snow is one clean white with a few flat blue brush marks
  float lumS = dot(col, vec3(0.3333));
  float grey = 1.0 - smoothstep(0.12, 0.3, max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b)));
  float snowM = smoothstep(0.3, 0.42, lumS) * grey * (1.0 - lake);
  vec3 white = vec3(0.73, 0.755, 0.8);
  float bw = nz(wp / vec2(23.0, 9.0)) * 0.6 + nz(wp / vec2(7.0, 2.6)) * 0.3 + nz(wp / 1.9) * 0.1;
  white = mix(white, vec3(0.6, 0.71, 0.86), smoothstep(0.55, 0.57, bw) * 0.7 * (1.0 - smoothstep(180.0, 500.0, dist)));
  float track = smoothstep(0.5, 0.66, lumS);
  white = mix(vec3(0.52, 0.62, 0.82), white, 0.45 + 0.55 * track);
  col = mix(col, white, snowM * 0.97);
  // broad drifts tilt the snow enough to fall into the shade tone, so slopes read as painted planes
  float du = nz(wp / 61.0 + 0.13) * 0.7 + nz(wp / 19.0) * 0.3;
  float dv = nz(wp / 61.0 + 0.61) * 0.7 + nz(wp / 19.0 + 0.4) * 0.3;
  surfN.xz = surfN.xz * 0.1 + (vec2(du, dv) - 0.5) * 3.4 * snowM * (1.0 - rmask);
}
`;
