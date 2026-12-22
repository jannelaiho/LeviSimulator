/** Skin, eyes and hair of the character body in the anime style. The names used here come from npc/body/shader.ts. */
export const ANIME_FACES_GLSL = `
void animeFace(inout vec3 col, inout float ro) { face(col, ro); }
void animeEye(inout vec3 col, inout float ro) { eye(col, ro); }
void animeHair(inout vec3 col, inout float ro) { ro = 0.6; }
`;
