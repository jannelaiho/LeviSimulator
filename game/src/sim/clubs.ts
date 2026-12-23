import { venueTagValue } from "../place/venues";
export type ClubConcept = "disco" | "techno" | "lodge";

export function clubConcept(name: string, venueId = ""): ClubConcept {
  const tagged = venueTagValue(venueId, "concept");
  if (tagged === "disco" || tagged === "techno" || tagged === "lodge") return tagged;
  const n = name.toLowerCase();
  if (/apr[eè]s|lodge|kota|tupa/.test(n)) return "lodge";
  if (/taiga|metsä|forest|bunker|kellari/.test(n)) return "techno";
  if (/disco|disko|retro/.test(n)) return "disco";
  let h = 0;
  for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  return (["disco", "techno", "lodge"] as const)[h % 3];
}

export interface ClubDoor {
  maxIntox: number;
  refuse: string[];
  queue: number;
}
export const CLUB_DOOR: Record<ClubConcept, ClubDoor> = {
  disco: {
    maxIntox: 74,
    refuse: ["\"That's a lift pass. And you can't stand up. Ei.\"", '"You\'re swaying like a birch in a storm. Tomorrow!"'],
    queue: 1,
  },
  techno: {
    maxIntox: 62,
    refuse: [
      '"Not tonight." He looks at your ski jacket for a long time.',
      '"Dress code is black and sober. You are neither."',
      '"Who\'s playing tonight?" You don\'t know. "Exactly. Next."',
    ],
    queue: 1.6,
  },
  lodge: {
    maxIntox: 80,
    refuse: ['"Boots on is fine. Feet on is required. Go and eat a makkara first."'],
    queue: 0.6,
  },
};

export const CLUB_COPY: Record<ClubConcept, { sub: string; line: string[]; board: string }> = {
  disco: {
    sub: "at the bar",
    line: [
      '"Student card? A lift pass also works. Anything works."',
      "\"Disco Pinkki? It's pink. That's the whole recipe.\"",
      "The bar is sticky. Your elbow is now part of it.",
    ],
    board: "OPISKELIJAHINNAT · STUDENT PRICES",
  },
  techno: {
    sub: "at the bar",
    line: [
      "The bartender says nothing. Points at the board. Waits.",
      "\"Black Taiga. It's black. It's 4 a.m. somewhere.\"",
      '"Water is free. Dancing for nine hours is not."',
    ],
    board: "BAR · BLACK",
  },
  lodge: {
    sub: "at the bar",
    line: [
      '"Boots on, jackets off, ring the bell if you\'re rich!"',
      '"Tuolihissi: hot, sweet, and it lifts you up."',
      '"The ice bar is round the back. Bring a friend."',
    ],
    board: "HISSI · BAARI",
  },
};

export const LAST_SONG_H = 3.0;
export const CLUB_CLOSE_H = 3.5;
export const CLUB_OPEN_H = 6;
export const LAST_SONG: Record<ClubConcept, string> = {
  disco: 'LAST SONG! Everyone sings "Porsas, Porsas, ikuisesti". Nobody knows the second verse.',
  techno: "Last track: one kick drum. The crowd claps when it stops.",
  lodge: "Last song: humppa. The whole room forms a train. You are carriage number four.",
};
