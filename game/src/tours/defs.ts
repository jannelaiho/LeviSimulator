/**
 * (tours) The four day trips: names, prices, opening hours on the game clock, leaderboard ids, texts.
 * Parody names only. Hours are generous on purpose: online the world clock is shared and cannot be skipped
 * (a game hour is a real minute), so every tour starts on demand any time inside its window.
 */
export type TourId = "husky" | "reindeer" | "safari" | "aurora";
export const TOUR_IDS: TourId[] = ["husky", "safari", "reindeer", "aurora"];

export const COMPANY = "Lapland Overpromise Safaris";
export const COMPANY_SHORT = "Overpromise Safaris";
export const COMPANY_SLOGAN = '"Nature guarantees nothing. Neither do we."';

export interface TourDef {
  id: TourId;
  name: string;
  /** one line for the menu / app */
  blurb: string;
  price: number;
  /** open from..to (game hours; to < from wraps past midnight) */
  from: number;
  to: number;
  /** leaderboard id (src/scores/boards.ts) */
  board: string;
  /** where it starts, for the waypoint label */
  startLabel: string;
}

export const TOURS: Record<TourId, TourDef> = {
  husky: {
    id: "husky",
    name: "Husky safari",
    blurb: "drive your own dog team round the forest loop, timed",
    price: 45,
    from: 8,
    to: 20,
    board: "tours.husky",
    startLabel: "Husky safari: the kennels",
  },
  safari: {
    id: "safari",
    name: "Snowmobile safari",
    blurb: "guided convoy to the lean-to on the lake shore, sausage included",
    price: 55,
    from: 8,
    to: 23,
    board: "tours.safari",
    startLabel: "Snowmobile safari: the shed",
  },
  reindeer: {
    id: "reindeer",
    name: "Reindeer sleigh ride",
    blurb: "a slow lap in a sleigh, lichen for the herd, hot juice in the kota",
    price: 30,
    from: 9,
    to: 21,
    board: "tours.reindeer",
    startLabel: "Reindeer farm: the sleigh",
  },
  aurora: {
    id: "aurora",
    name: "Aurora hunt",
    blurb: "out to the dark lake shore to wait for the northern lights",
    price: 35,
    from: 17,
    to: 6,
    board: "tours.aurora",
    startLabel: "Aurora hunt: the sled",
  },
};
/** aurora hunt by snowmobile sled instead of the minibus: surcharge */
export const AURORA_SLED_EXTRA = 15;

export const BOARD_DEFS = {
  husky: "tours.husky",
  safari: "tours.safari",
  reindeer: "tours.reindeer",
  aurora: "tours.aurora",
} as const;

export function hourOpen(def: TourDef, hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return def.from <= def.to ? h >= def.from && h < def.to : h >= def.from || h < def.to;
}
export const hh = (h: number): string => `${String(h).padStart(2, "0")}:00`;
export const hoursText = (d: TourDef): string => `${hh(d.from)}–${hh(d.to)}`;

export const GUIDE = "Jorma";
export const HERDER = "Antti";
export const MUSHER = "Kaisa";
export const AURORA_GUIDE = "Aila";

/** the dogs, lead pair first */
export const DOGS = ["Räyh", "Möly", "Pulla", "Kossu", "Nakki", "Sisu"];

export const HERDER_LINES = [
  "This is Tauno. He is the fastest reindeer on the farm. That is not saying much.",
  "People ask if reindeer can fly. Only once. Off the trailer. He was fine.",
  "In Lapland there are more reindeer than people. The reindeer are better company.",
  "We count them every autumn. They also count us. Nobody shares the numbers.",
  "Tauno knows the way. If I fall asleep, do not wake me. Wake him.",
  "Lichen grows one centimetre a year. He eats a year in one bite. He is not sorry.",
  "The sleigh has no brakes. It has never needed them.",
  "My grandfather drove this trail. Same reindeer, I think. Same blanket, for sure.",
  "If he stops, he is thinking. If he thinks for long, he is asleep.",
  "Do not ask how many reindeer I have. It is like asking for my bank balance. It is also low.",
  "Yes, this is top speed. We call it 'poronkusema': how far a reindeer goes before it must pee.",
  "Tourists want a white one. The white ones want no tourists.",
];
export const HERDER_STOP = ["He has found lichen. We wait. This is the tour now.", "Union break. He has a very strong union."];
export const HERDER_END = "That was the ride. Tauno thanks you by ignoring you. Lichen for the herd is by the fence, juice is in the kota.";

export const GUIDE_BRIEF = "Thumb throttle is W. Brake is S. I go first. You stay behind me, one line, like ducklings.";
export const GUIDE_OVERTAKE = [
  "I am the guide. That is why I am in front.",
  "Behind me. BEHIND. It is one word.",
  "If you know the way better, you can also pay the insurance.",
];
export const GUIDE_OFF = ["The trail is where the sticks are. You are where the sticks are not.", "Back in line, please. The forest bills by the tree."];
export const GUIDE_SLOW = ["I can wait. I am paid by the hour.", "Thumb. Throttle. The right one.", "We are losing daylight. Joke. There is no daylight."];
export const GUIDE_CLOSE = ["Not so close. My brake lights are decorative."];
export const GUIDE_BREAK = "Sausage break. The fire is lit, the makkara is in the box. Ten minutes. Finnish minutes.";
export const GUIDE_GO = "Helmets on. Same order back. You were behind me, in case you forgot.";
export const GUIDE_KILL = "Jorma presses a button on his key ring. Your engine dies. Tour over, no refund.";

export const MUSHER_BRIEF = "They only know two speeds: asleep and GO. Stand on the brake until you mean it.";
export const MUSHER_LINES_OFF = [
  "You fell off. The dogs did not notice. They never do.",
  "Rule one: never let go of the sled. You have now learned rule one.",
  "The team leaves without you. They look happier.",
];

export const AURORA_LINES = {
  wait: ["Now we wait. The aurora does not read the brochure.", "Lights off, please. Yes, the phone too. No, especially the phone."],
  cloud: ["It is behind the cloud. It is always behind the cloud.", "Very strong tonight, the forecast says. Up there. Above that."],
  quiet: ["Clear sky. No aurora. The sun is having a day off.", "Sometimes the sky is just dark. This is also nature."],
  faint: ["There, a grey smudge. The camera sees green. Trust the camera.", "That is it starting. Or a cloud. One of them."],
  show: ["THERE. Camera, camera, camera!", "Revontulet. Do not wave at it. It does not wave back."],
  bust: "Nothing. It was behind the cloud all along. You get hot juice.",
  dusk: "Too light for it yet. We drink juice until the sky gets serious.",
};
