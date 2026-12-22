/** The shadow side of everything indoors: dark, but still the thing's own colour, so a room stays readable. */
export const ANIME_ROOM_GLSL = `
vec3 animeRoom( vec3 albedo, vec3 sky ) {
  return vec3( 0.008, 0.009, 0.012 ) + albedo * sky * 0.42;
}
`;
