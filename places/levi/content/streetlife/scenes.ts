import type { Pt } from "../../../../game/src/types";
import type { Outfit } from "../../../../game/src/npc/look";
import type { RoleName } from "../../../../game/src/npc/body/cast";
import type { PoseName } from "./poses";
import type { HeldName, PropName } from "./props";

/** Metres in the scene: to the right for somebody who faces the road, and away from the road. */
export type Local = readonly [number, number];

export interface Person {
  who: string;
  outfit: Outfit;
  cast?: RoleName;
  jacket?: string;
  scale?: number;
  at: Local;
  looksAt: Local;
  pose?: PoseName;
  held?: HeldName;
}

/** The first and the last day of the year it is there: month, day, month, day. */
export type Days = readonly [number, number, number, number];
export function onDays(days: Days | undefined, month: number, day: number): boolean {
  if (!days) return true;
  const now = month * 100 + day;
  const from = days[0] * 100 + days[1];
  const to = days[2] * 100 + days[3];
  return from <= to ? now >= from && now <= to : now >= from || now <= to;
}

/** Somebody by their place in `people`. */
export type Said = readonly [who: number, text: string];

export interface Beat {
  street: string;
  /** hours of the day it is there */
  hours: readonly [number, number];
  days?: Days;
  people: readonly Person[];
  props?: PropName;
  /** round things nobody walks or drives through: x, z, radius */
  solid?: readonly (readonly [number, number, number])[];
  lines: readonly Said[];
  ask: string;
  answers: readonly (readonly Said[])[];
  sound?: { name: string; every: number; gain: number };
}

/** Stands beside the road; the yaw faces it. */
export interface Standing extends Beat {
  at: Pt;
  yaw: number;
}

/** Goes to and fro on the street itself, between two distances along it. */
export interface Walking extends Beat {
  from: number;
  to: number;
  /** metres to the right of the middle of the street, on the way out */
  aside: number;
  /** how much further from the middle the way back is */
  loop: number;
  out: number;
  back: number;
  rest: number;
}

export type Scene = Standing | Walking;
export const walks = (s: Scene): s is Walking => "from" in s;

export const SCENES = {
  katkantie: {
    street: "Kätkäntie",
    at: [-1861, -2638.9],
    yaw: -2.52,
    hours: [9, 17],
    people: [{ who: "Postie", outfit: "local", cast: "pensioner", jacket: "#d4621f", at: [-1.35, -0.55], looksAt: [-1.35, 1], pose: "post", held: "letter" }],
    props: "mailboxes",
    solid: [
      [-1.4, 0.3, 0.3],
      [-0.7, 0.3, 0.3],
      [0, 0.3, 0.3],
      [0.7, 0.3, 0.3],
      [1.4, 0.3, 0.3],
    ],
    lines: [
      [0, '"Nine boxes, no houses. The post still comes."'],
      [0, '"Number 14 has complained. There is no number 14."'],
    ],
    ask: "Look in a mailbox",
    answers: [
      [[0, '"That is a water bill for number 9. There is no number 9."']],
      [[0, '"That one says welcome to your new home. The stamp is from 1987."']],
      [
        [0, '"A pizza menu. They deliver to houses only."'],
        [0, '"That one is mine."'],
      ],
    ],
  },
  katkanraitti: {
    street: "Kätkänraitti",
    at: [-2106.3, -2353.6],
    yaw: 1.34,
    hours: [10, 18],
    people: [
      { who: "Treasure hunter", outfit: "street", cast: "safariTourist", at: [-0.9, 0.2], looksAt: [-2, -1], pose: "phone" },
      { who: "Treasure hunter", outfit: "ski", cast: "tiredParent", at: [1.1, -0.4], looksAt: [1.2, -2], pose: "kneel" },
    ],
    props: "digging",
    solid: [[0.35, 1.5, 0.12]],
    lines: [
      [0, '"Four metres that way. It was four metres from there too."'],
      [0, '"The hint says: under snow."'],
    ],
    ask: "Help look for the cache",
    answers: [
      [[1, '"Please do not say it is the green box on the post."']],
      [
        [0, '"We saw it. We wanted to find it."'],
        [1, '"Now we have to log it."'],
      ],
      [[1, '"There are two names in the logbook. Both are ours."']],
    ],
  },
  katkanlenkki: {
    street: "Kätkänlenkki",
    at: [-2148.6, -2189.4],
    yaw: 1.32,
    hours: [10, 18],
    people: [
      { who: "Dad", outfit: "ski", cast: "tiredParent", at: [-1.9, 0.75], looksAt: [-1.9, 3], pose: "count" },
      { who: "Grandpa", outfit: "local", cast: "pensioner", at: [1.5, 0.85], looksAt: [1.5, -3], pose: "stiff" },
      { who: "Kid", outfit: "kid", at: [0.1, 1.5], looksAt: [0.1, -3], pose: "crouch" },
    ],
    props: "hiding",
    solid: [
      [-1.9, 1.2, 0.15],
      [0.1, 0.95, 0.22],
    ],
    lines: [
      [0, '"...sixty-one, sixty-two, sixty-two..."'],
      [1, '"Walk on. I am a pole."'],
      [2, '"He never finds Grandpa."'],
    ],
    ask: "Tell where they hide",
    answers: [
      [
        [1, '"Traitor."'],
        [0, '"I heard nothing. Sixty-three."'],
      ],
      [[2, '"We have hidden since lunch."']],
      [[0, '"I know. It is quiet here with my eyes shut."']],
    ],
  },
  kelorakka: {
    street: "Kelorakka",
    at: [-647.6, -2256.5],
    yaw: -0.45,
    hours: [9, 17],
    people: [
      { who: "Sawyer", outfit: "local", cast: "liftMechanic", at: [0, 1.38], looksAt: [0, 0], pose: "sawNear" },
      { who: "Brother", outfit: "local", cast: "iceFisher", at: [0, -1.38], looksAt: [0, 0], pose: "sawFar" },
    ],
    props: "sawing",
    solid: [
      [-0.9, 0, 0.35],
      [0, 0, 0.3],
      [0.9, 0, 0.35],
      [-2.3, 1.2, 0.5],
    ],
    lines: [
      [0, '"It stood dead for a hundred years. He says it needs one more."'],
      [1, '"The saw is his. The log is mine. The chainsaw is in the shop."'],
    ],
    ask: "Count the rings",
    answers: [
      [[1, '"Lost count at 340? The last hundred are very thin."']],
      [
        [0, '"It was a small tree when they built the church."'],
        [1, '"It was in the way then too."'],
      ],
    ],
    sound: { name: "saw", every: 1.2, gain: 0.5 },
  },
  sieppuratie: {
    street: "Sieppuratie",
    at: [-721.6, -2183.2],
    yaw: -2.06,
    hours: [9, 16],
    people: [{ who: "Neighbour", outfit: "street", cast: "dogWalker", at: [0, 0], looksAt: [0.4, -2], pose: "feed" }],
    lines: [
      [0, '"This one is called Invoice. It comes every month."'],
      [0, '"It takes the sausage and leaves the mustard."'],
    ],
    ask: "Hold still for the jay",
    answers: [[[0, '"It likes hats."']], [[0, '"It has gone through your hood. It found nothing it wanted."']], [[0, '"Now it knows where you live."']]],
  },
  nuottitie: {
    street: "Nuottitie",
    at: [-781.6, -2367.9],
    yaw: -1.23,
    hours: [14, 21],
    people: [{ who: "Tuba", outfit: "local", cast: "sledGuide", at: [0, 0], looksAt: [0, -2], pose: "tuba", held: "tuba" }],
    props: "stand",
    solid: [[0.55, -0.75, 0.12]],
    lines: [
      [0, '"We split up over the tempo. Each of us took a street."'],
      [0, '"I play the one and the three. Nobody thanks the one and the three."'],
    ],
    ask: "Ask the tuba to join the band",
    answers: [[[0, '"If the others count me in, I follow."']], [[0, '"I followed once. It was the wrong wedding."']]],
  },
  savelpolku: {
    street: "Sävelpolku",
    at: [-715.5, -2421.9],
    yaw: -1.36,
    hours: [14, 21],
    people: [{ who: "Clarinet", outfit: "street", cast: "partyGoer", at: [0, 0], looksAt: [0, -2], pose: "clarinet", held: "clarinet" }],
    props: "stand",
    solid: [[0.55, -0.75, 0.12]],
    lines: [
      [0, '"I have the melody. They have the van."'],
      [0, '"The accordion rushes. The tuba is a tuba."'],
    ],
    ask: "Ask the clarinet to join the band",
    answers: [[[0, '"They can join me."']], [[0, '"Fine. From the top."']]],
  },
  sointutie: {
    street: "Sointutie",
    at: [-785.4, -2463.2],
    yaw: 2.99,
    hours: [14, 21],
    people: [{ who: "Accordion", outfit: "local", cast: "pensioner", at: [0, 0], looksAt: [0, -2], pose: "accordion", held: "accordion" }],
    props: "stand",
    solid: [[0.55, -0.75, 0.12]],
    lines: [
      [0, '"I am not late. They are early."'],
      [0, '"Three chords. I have never needed the third."'],
    ],
    ask: "Ask the accordion to join the band",
    answers: [[[0, '"I never left. I am two streets behind."']], [[0, '"Tell them it goes like this."']]],
  },
  rikinanmukka: {
    street: "Rikinänmukka",
    at: [-1716.3, -2612],
    yaw: 2.07,
    hours: [9, 18],
    people: [
      { who: "Mover", outfit: "local", cast: "liftMechanic", at: [-1.1, 0.1], looksAt: [0.6, -0.4], pose: "address", held: "letter" },
      { who: "Mover", outfit: "street", cast: "teenager", at: [1.35, 0.35], looksAt: [2.6, -2.4], pose: "pointing" },
    ],
    props: "stove",
    solid: [
      [0, -0.1, 0.45],
      [0, 0.6, 0.4],
    ],
    lines: [
      [0, '"Number 12, it says. A yellow house."'],
      [0, '"There is no 11 either."'],
      [1, '"180 kilos of stove, and he says it was on the way."'],
    ],
    ask: "Read the address",
    answers: [
      [[0, '"Rikinänmukka 12. The delivery date is next summer."']],
      [
        [0, '"Then we wait."'],
        [1, '"I have a lecture tomorrow."'],
      ],
    ],
  },
  makitalontie: {
    street: "Mäkitalontie",
    at: [-2262.7, -1923.8],
    yaw: -3.03,
    hours: [10, 16],
    people: [
      { who: "Estate agent", outfit: "street", cast: "partyGoer", jacket: "#22304a", at: [-0.9, 0.9], looksAt: [0.9, 0.8], pose: "showing" },
      { who: "Buyer", outfit: "street", cast: "tiredParent", at: [0.95, 0.75], looksAt: [-0.9, 0.9], pose: "crossed" },
    ],
    props: "plot",
    solid: [
      [-0.47, -1.5, 0.1],
      [0, -1.5, 0.3],
      [0.47, -1.5, 0.1],
      [1.6, 1.7, 0.42],
    ],
    lines: [
      [0, '"And this is the living room. South light, from April."'],
      [1, '"It feels bigger than in the pictures."'],
      [0, '"Mind the wall."'],
    ],
    ask: "Knock on the door",
    answers: [
      [
        [0, '"Shoes off, please!"'],
        [1, '"I just mopped."'],
      ],
      [[0, '"You came in through the sauna."']],
      [
        [1, '"Can you hear the neighbours?"'],
        [0, '"Not before 2031."'],
      ],
    ],
  },
  ylalevintie: {
    street: "Ylä-Levin tie",
    from: 15,
    to: 85,
    aside: 2.9,
    loop: 1.6,
    out: 1.35,
    back: 1.35,
    rest: 2,
    hours: [9, 17],
    people: [{ who: "Skier", outfit: "ski", cast: "oldRacer", at: [0, 0], looksAt: [0, -1], pose: "pulling" }],
    lines: [
      [0, '"The snow is good. I just miss the resistance."'],
      [0, '"The coach said to leave the car. I kept a part of it."'],
    ],
    ask: "Ask about the tyre",
    answers: [[[0, '"In summer I pull a lighter one. A summer tyre."']], [[0, '"This is the easy day. Thursday has a rim in it."']]],
  },
  immeltie: {
    street: "Immeltie",
    at: [-2349, -1316.9],
    yaw: -1.96,
    hours: [11, 19],
    people: [{ who: "Fisherman", outfit: "local", cast: "iceFisher", at: [0, 0], looksAt: [0, -2], pose: "fish" }],
    props: "catch",
    solid: [[1.25, 0.2, 0.4]],
    lines: [
      [0, '"Ask me how big it was."'],
      [0, '"The one on the sled is the bait."'],
    ],
    ask: "Ask how big it was",
    answers: [
      [[0, '"This big."']],
      [[0, '"This big. I had cold hands before."']],
      [[0, '"It pulled me half a metre."']],
      [[0, '"They had to fill the lake again."']],
    ],
  },
  kuntorata: {
    street: "Valaistu kuntorata",
    at: [-1677.3, -1447.7],
    yaw: 0.61,
    hours: [9, 20],
    people: [
      { who: "Blue wax", outfit: "ski", cast: "oldRacer", jacket: "#2a5aa8", at: [-0.45, 0.75], looksAt: [-0.4, -0.5], pose: "waxing", held: "cork" },
      { who: "Violet wax", outfit: "ski", cast: "skiInstructor", jacket: "#6a4a94", at: [1.35, 0.3], looksAt: [-0.4, 0.6], pose: "crossed" },
    ],
    props: "waxing",
    solid: [
      [-0.8, 0, 0.3],
      [0, 0, 0.3],
      [0.8, 0, 0.3],
    ],
    lines: [
      [0, '"Feel that. Minus six. Blue."'],
      [1, '"In the shade it is minus seven."'],
      [0, '"We were going to ski in the morning."'],
    ],
    ask: "Ask which wax",
    answers: [
      [
        [0, '"Blue."'],
        [1, '"Violet."'],
      ],
      [
        [1, '"Violet, with blue under it."'],
        [0, '"So blue."'],
      ],
      [[0, '"We have not left this bench since 2019."']],
    ],
  },
  portaat: {
    street: "Levin portaat",
    from: 14,
    to: 74,
    aside: 0,
    loop: 0,
    out: 0.7,
    back: 1,
    rest: 4,
    hours: [9, 16],
    people: [{ who: "Step counter", outfit: "ski", cast: "tiredParent", at: [0, 0], looksAt: [0, -1] }],
    lines: [],
    ask: "Say hello",
    answers: [[[0, '"Hello. Now where was I."']], [[0, '"One. Thank you."']], [[0, '"My watch counts. I do not trust it."']]],
  },
  konttisentie: {
    street: "Konttisentie",
    at: [-2212.2, -1611.7],
    yaw: -2.61,
    hours: [8, 15],
    people: [
      { who: "Neighbour", outfit: "local", cast: "pensioner", at: [-1.15, 0.3], looksAt: [0.6, 0.1], pose: "shovelA" },
      { who: "Other neighbour", outfit: "local", cast: "dogWalker", at: [1.15, -0.1], looksAt: [-0.6, 0.1], pose: "shovelB" },
    ],
    props: "border",
    solid: [
      [-2.1, 1, 0.55],
      [2.1, 0.9, 0.55],
    ],
    lines: [
      [0, '"I am only putting it back."'],
      [1, '"His side starts at the stick. The stick moves."'],
    ],
    ask: "Ask whose snow it is",
    answers: [
      [
        [0, '"His."'],
        [1, '"His."'],
      ],
      [
        [1, '"It fell on his side."'],
        [0, '"It was going to yours."'],
      ],
      [[0, '"In May it is nobody\'s."']],
    ],
  },
  konttisenkuja: {
    street: "Konttisenkuja",
    at: [-2188.4, -1708.4],
    yaw: 3.08,
    hours: [7, 21],
    people: [{ who: "Dog owner", outfit: "street", cast: "dogWalker", at: [-0.75, 0.2], looksAt: [0.75, -0.1], pose: "leash" }],
    lines: [
      [0, '"He is a sled dog. Nobody has told him."'],
      [0, '"We left home on Thursday."'],
    ],
    ask: "Pat the dog",
    answers: [[[0, '"He got up! Which way is home?"']], [[0, '"Do it again. Walk with us."']], [[0, '"He did the same to the vet."']]],
  },
  rakettivahti: {
    street: "Ylä-Levin tie",
    at: [-800.4, -2063.1],
    yaw: 1.59,
    hours: [12, 19],
    days: [12, 27, 12, 31],
    people: [{ who: "Rocket owner", outfit: "local", cast: "liftMechanic", at: [-0.55, 0.35], looksAt: [-0.55, -2], pose: "onWatch" }],
    props: "launch",
    solid: [
      [0.75, 0.45, 0.5],
      [-1.35, 0.6, 0.2],
    ],
    lines: [
      [0, '"Allowed from six on the thirty-first. I like to be early."'],
      [0, '"Best spot on the hill. My father stood here before me."'],
    ],
    ask: "Ask about the rocket",
    answers: [
      [[0, '"One rocket. Forty euros. It has to count."']],
      [[0, '"The angle is from last year. Last year it went into a sauna."']],
      [[0, '"The coffee ran out on the twenty-eighth. I do not leave the bottle."']],
    ],
  },
  pullokori: {
    street: "Sointutie",
    at: [-870.7, -2460.4],
    yaw: -0.02,
    hours: [11, 19],
    days: [12, 27, 12, 31],
    people: [{ who: "Host", outfit: "street", cast: "tiredParent", at: [-0.62, 0.6], looksAt: [2, 0.6], pose: "leaning" }],
    props: "kicksled",
    solid: [[0.3, 0.6, 0.5]],
    lines: [
      [0, '"Twenty-four bottles. Twenty are lemonade. Nobody will ask about the lemonade."'],
      [0, '"The shop is downhill. Home is not."'],
      [0, '"There is an accordion that way. I am going this way."'],
    ],
    ask: "Offer to push",
    answers: [
      [[0, '"No. If you push, I owe you a bottle."']],
      [[0, '"Last year I carried it. Last year I had a back."']],
      [[0, '"Twelve guests said yes. Nine said they bring nothing."']],
    ],
  },
  tahtisade: {
    street: "Valaistu kuntorata",
    at: [-1532.1, -1546.8],
    yaw: -2.55,
    hours: [15, 20],
    days: [12, 27, 1, 6],
    people: [
      { who: "Grandma", outfit: "local", cast: "pensioner", at: [0, 0.9], looksAt: [0, -2], pose: "minding", held: "packet" },
      { who: "Kid", outfit: "kid", at: [-1.2, -0.1], looksAt: [-0.8, -3], pose: "sparkling", held: "sparkler" },
      { who: "Little brother", outfit: "kid", scale: 0.52, at: [1.15, 0.15], looksAt: [0.6, -3], pose: "sparkling", held: "sparkler" },
    ],
    lines: [
      [1, '"I am writing my name. It is a long name."'],
      [0, '"One packet each, I said. They found where I keep the second."'],
      [2, '"Look. A circle. It stays if you blink."'],
    ],
    ask: "Read the name in the air",
    answers: [
      [
        [1, '"No. That was an A."'],
        [2, '"It was a house."'],
      ],
      [[0, '"Forty seconds a stick. It is the quietest they are all year."']],
      [[2, '"Now I write yours. Stand still."']],
    ],
  },
  lakaisija: {
    street: "Konttisentie",
    at: [-2150.6, -1621.5],
    yaw: 0.11,
    hours: [9, 16],
    days: [1, 1, 1, 6],
    people: [{ who: "Sweeper", outfit: "local", cast: "pensioner", jacket: "#5b6f3a", at: [-0.3, 0.5], looksAt: [-0.3, -2], pose: "sweeping", held: "broom" }],
    props: "spent",
    solid: [
      [1.45, 0.75, 0.32],
      [-1.6, 0.9, 0.22],
    ],
    lines: [
      [0, '"Nobody lives at this end. Everybody shoots from it."'],
      [0, '"Forty rockets went up. I have swept up fifty-two sticks."'],
    ],
    ask: "Pick up a stick",
    answers: [
      [[0, '"That one is from last year. It was under the snow, waiting."']],
      [[0, '"The bang is theirs. The stick is the village\'s."']],
      [[0, '"Keep it. Everybody else left theirs."']],
    ],
  },
} as const satisfies Record<string, Scene>;

export type SceneId = keyof typeof SCENES;
export const BAND: readonly SceneId[] = ["nuottitie", "savelpolku", "sointutie"];
