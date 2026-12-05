/**
 * (clubs) Every nightclub has its own identity. The map data only says "club"; the name picks the concept,
 * which then shapes the floor plan (interiors/clubs.ts), the props and light show (interiors/clubProps.ts,
 * clubFx.ts), the playlist (audio/playlist.ts), the menu (sim/items.ts), the crowd (interiors/life.ts) and the
 * door policy (sim/commands.ts). Pure and deterministic, no imports: safe for the sim, the renderer and audio.
 *
 *  - disco  Hullu Porsas: retro 80s/90s disco on student night: lit tile floor, a mirror ball, neon pigs, a
 *           karaoke stage, haalarit (student overalls), cheap drinks, a dance-off ring and a photo booth.
 *  - techno Taiga: concrete warehouse in a birch forest: a raised DJ booth on scaffolding, strobes, haze,
 *           lasers, an all-black crowd, a strict door, a VIP gallery with bottle service under a mirror ceiling.
 *  - lodge  Hissi Après Ski & Night Club: log-cabin après club: fire, antlers, chairlift seats, a gondola DJ
 *           booth, humppa-meets-house, a bell that rings a round for the house, and an ice bar with an ice luge.
 */
export type ClubConcept = "disco" | "techno" | "lodge";

/** Which concept a club venue (kind "club", not the arena) gets. Unknown names cycle deterministically. */
export function clubConcept(name: string): ClubConcept {
  const n = name.toLowerCase();
  if (/apr[eè]s|hissi|lodge|kota|tupa/.test(n)) return "lodge";
  if (/taiga|metsä|forest|bunker|kellari/.test(n)) return "techno";
  if (/porsas|disco|disko|retro/.test(n)) return "disco";
  let h = 0;
  for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  return (["disco", "techno", "lodge"] as const)[h % 3];
}

export interface ClubDoor {
  /** turned away above this intox */
  maxIntox: number;
  /** the bouncer's no */
  refuse: string[];
  /** outdoor queue length multiplier at peak (npc/pedestrians.ts) */
  queue: number;
}
export const CLUB_DOOR: Record<ClubConcept, ClubDoor> = {
  disco: {
    maxIntox: 86,
    refuse: ["\"Student card? That's a lift pass. And you can't stand up. Ei.\"", "\"Haalarit or not, you're swaying like a birch in a storm. Tomorrow!\""],
    queue: 1,
  },
  techno: {
    maxIntox: 62,
    refuse: [
      "\"Not tonight.\" He looks at your neon ski jacket for a long time. \"Not tonight.\"",
      "\"Dress code is black. And sober-ish. You are neither.\"",
      "\"Who's playing tonight?\" You don't know. \"Exactly. Next.\"",
    ],
    queue: 1.6,
  },
  lodge: {
    maxIntox: 92,
    refuse: ["\"Boots on is fine. Feet on is required. Go and eat a makkara first.\""],
    queue: 0.6,
  },
};

/** Bartender lines per concept (the menu's opening line). */
export const CLUB_COPY: Record<ClubConcept, { sub: string; line: string[]; board: string }> = {
  disco: {
    sub: "at the bar",
    line: [
      "\"STUDENT NIGHT! Show me your haalarit or your student card. A lift pass also works. Anything works.\"",
      "\"Disco Pinkki? It's pink. That's the whole recipe.\"",
      "The bartender slides a sticky menu across the sticky bar. Your elbow is now part of the bar.",
    ],
    board: "OPISKELIJAHINNAT · STUDENT PRICES",
  },
  techno: {
    sub: "at the bar",
    line: [
      "The bartender, dressed in black, says nothing. Points at the board. Waits.",
      "\"Black Taiga. It's black. It's taiga. It's 4 a.m. somewhere.\"",
      "\"Water is free. Dancing for nine hours is not.\"",
    ],
    board: "BAR · BLACK",
  },
  lodge: {
    sub: "at the bar",
    line: [
      "\"Tervetuloa Hissiin! Boots on, jackets off, ring the bell if you're rich!\"",
      "\"Tuolihissi: hot, sweet, and it lifts you up. Like the chairlift, but legal after 22.\"",
      "\"The ice bar is round the back. Bring a fur. Or a friend.\"",
    ],
    board: "HISSI · BAARI",
  },
};

/** Crowd per concept (interiors/life.ts and the layout builders). */
export const CLUB_CROWD: Record<ClubConcept, { name: string; vibe: string }> = {
  disco: { name: "students in haalarit + 90s tracksuits", vibe: "arms up, pointing, sing-alongs" },
  techno: { name: "all black, sunglasses at 2 a.m.", vibe: "stomp, nod, eyes closed, nobody talks" },
  lodge: { name: "ski boots and puffers, sweaty helmets on the rack", vibe: "humppa hops, table dancing, conga" },
};

/** The closing ritual: game hour it starts (venue closes ~03:30). */
export const LAST_SONG_H = 3.0;
export const LAST_SONG: Record<ClubConcept, string> = {
  disco: "LAST SONG! The lights come up, everyone puts an arm round a stranger and sings \"Porsas, Porsas, ikuisesti\". Nobody knows the second verse.",
  techno: "Last track. The DJ plays one kick drum for twenty minutes. The crowd claps when it stops. Then the house lights. Everyone squints like a mole.",
  lodge: "Last song: humppa. The whole room forms a train and hops out towards the door. You are carriage number four.",
};
