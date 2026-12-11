/**
 * The webcams' ids, names and one-line descriptions, in list order. Shared by the game (cams.ts places them) and
 * the Worker, which names the camera in a /cam/<id> link's preview (worker/camLink.ts). Ids are stable: links use them.
 */
export const CAM_NAMES = {
  square: ["Levin tori", "The village square"],
  street: ["Hissitie", "Sirkka's main street"],
  apres: ["Après-ski", "Outside the après-ski club"],
  porsas: ["Hullu Porsas Areena", "The club and the road past it"],
  porsasIn: ["Hullu Porsas inside", "The club's dance floor"],
  front: ["Eturinne", "The front slope from the bottom"],
  liftBase: ["Eturinne lifts", "The queue at the gondola and the chairlift"],
  frontTop: ["Glacier Express top", "The top station and the front slopes"],
  worldcup: ["World Cup slope", "Levi Black, the slalom course"],
  tuikku: ["Tuikkuu", "The fell restaurant and its sun deck"],
  tuikkuIn: ["Tuikkuu inside", "The panorama hall"],
  summit: ["Levi summit", "The top of the fell and the gondola"],
  gondola: ["Gondoli 2000", "The gondola's bottom station"],
  south: ["Levi South", "Sunny Express and the South slopes"],
} as const satisfies Record<string, readonly [string, string]>;

export type CamId = keyof typeof CAM_NAMES;

export const isCamId = (v: string): v is CamId => Object.hasOwn(CAM_NAMES, v);

/** the address of a camera's link */
export const camPath = (id: string): string => `/cam/${id}`;

/** the camera a page address names, if any */
export const camFromPath = (path: string): CamId | null => {
  const m = /^\/cam\/([a-zA-Z]{1,16})\/?$/.exec(path);
  return m && isCamId(m[1]) ? m[1] : null;
};
