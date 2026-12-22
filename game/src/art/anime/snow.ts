export const ANIME_SNOW_F = `
{
  // wipe the photographic mottling: snow is one clean white with a few flat blue brush marks
  float lumS = dot(col, vec3(0.3333));
  float grey = 1.0 - smoothstep(0.12, 0.3, max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b)));
  float snowM = smoothstep(0.3, 0.42, lumS) * grey * (1.0 - lake);
  vec3 white = vec3(0.86, 0.85, 0.8);
  // trodden snow keeps one greyer paint, cut with a hard edge
  white = mix(vec3(0.66, 0.68, 0.64), white, smoothstep(0.5, 0.53, lumS + (nz(wp / 1.7) - 0.5) * 0.1));
  col = mix(col, white, snowM);
  // broad drifts tilt the snow enough to fall into the shade tone, so slopes read as painted planes
  float du = nz(wp / 61.0 + 0.13) * 0.7 + nz(wp / 19.0) * 0.3;
  float dv = nz(wp / 61.0 + 0.61) * 0.7 + nz(wp / 19.0 + 0.4) * 0.3;
  surfN.xz = surfN.xz * 0.1 + (vec2(du, dv) - 0.5) * 1.5 * snowM * (1.0 - rmask);
}
`;
