/** People: skin and eyes stay on the paper with their drawn features in ink; cloth keeps its tone but loses weave and dirt. */
export const BODY_TONE = `
#define MANGA_KEY
float mangaFloor = 0.0;
{
  const vec3 W = vec3(0.3, 0.59, 0.11);
  float own = max(dot(vC1, W), 1e-3), now = dot(diffuseColor.rgb, W);
  if (vMat == 4 || vMat == 16) diffuseColor.rgb = vec3(now < own * 0.5 ? 0.0 : 0.82);
  else if (vMat == 11) diffuseColor.rgb = vec3(now < 0.2 ? 0.0 : 0.95);
  else if (vMat != 8 && vMat != 9 && abs(now - own) < 0.45 * own) diffuseColor.rgb = vC1;
}
`;
