/**
 * The cutscenes of the last four givers (Günther, Veikko, Jouni, Raimo) and the Legend of Levi promotion. Built from
 * the same two shot patterns as scenes.ts so the camera work matches; ids are saved in the seen list, so append new
 * scenes and never rename one.
 */
import type { Act } from "../events/actors";
import type { GiverId } from "../quests/defs";
import type { CastSpot, Scene, Shot } from "./script";

type Line = readonly [text: string, act?: Act];

/** A first meeting: a close shot, an over-the-shoulder shot and a pull-back, each with one line from the giver. */
function meet(giver: GiverId, a: Line, b: Line, c: Line): Scene {
  const shots: Shot[] = [
    {
      s: 3.2,
      from: { at: "giver", eye: [3.6, 1.6, 1.6], look: [0, 1.45, 1.1] },
      to: { at: "giver", eye: [3.0, 1.6, 1.3], look: [0, 1.45, 1.0] },
      say: { who: "giver", text: a[0] },
      act: a[1] ?? "wave",
    },
    {
      s: 3.2,
      from: { at: "player", eye: [0.85, 1.9, 1.7], look: [0, 1.55, -2.2], fov: 45 },
      to: { at: "player", eye: [0.8, 1.88, 1.4], look: [0, 1.55, -2.2], fov: 42 },
      say: { who: "giver", text: b[0] },
      act: b[1] ?? "idle",
    },
    {
      s: 2.4,
      from: { at: "giver", eye: [-2.4, 2.0, 4.2], look: [0, 1.3, 0.8] },
      to: { at: "giver", eye: [-2.9, 2.3, 4.9], look: [0, 1.3, 0.8] },
      say: { who: "giver", text: c[0] },
      act: c[1] ?? "point",
    },
  ];
  return { id: `${giver}_meet`, giver, kind: "meet", shots };
}

/** A finale: the crowd speaks twice, the giver cheers and then thanks the player in a close shot. */
function finale(
  giver: GiverId,
  cast: readonly CastSpot[],
  who: string,
  lines: readonly [string, string, string, string, string],
  thanks: Act = "point",
): Scene {
  const shots: Shot[] = [
    {
      s: 3.6,
      from: { at: "giver", eye: [5.5, 3.6, 5.0], look: [0, 1.2, 0.6] },
      to: { at: "giver", eye: [4.6, 3.0, 4.4], look: [0, 1.2, 0.6] },
      say: { who, text: lines[0] },
      act: "idle",
      castAct: "idle",
    },
    {
      s: 3.6,
      from: { at: "giver", eye: [0.6, 1.6, 1.6], look: [-1.7, 1.55, 0.4], fov: 45 },
      to: { at: "giver", eye: [0.4, 1.6, 1.4], look: [-1.7, 1.55, 0.4], fov: 42 },
      say: { who, text: lines[1] },
      castAct: "point",
    },
    {
      s: 3.4,
      from: { at: "player", eye: [0.85, 1.9, 1.5], look: [0, 1.6, -2.2], fov: 42 },
      to: { at: "player", eye: [0.8, 1.88, 1.2], look: [0, 1.6, -2.2], fov: 40 },
      say: { who: "giver", text: lines[2] },
      act: "cheer",
      castAct: "cheer",
    },
    {
      s: 3.6,
      from: { at: "giver", eye: [-4.5, 2.2, 3.0], look: [0, 1.3, 0.2] },
      to: { at: "giver", eye: [-3.2, 2.0, 4.6], look: [0, 1.3, 0.2] },
      say: { who, text: lines[3] },
      castAct: "cheer",
    },
    {
      s: 3.4,
      from: { at: "giver", eye: [-0.85, 1.9, -1.5], look: [0, 1.5, 2.2], fov: 45 },
      to: { at: "giver", eye: [-0.8, 1.88, -1.2], look: [0, 1.5, 2.2], fov: 42 },
      say: { who: "giver", text: lines[4] },
      act: thanks,
      castAct: "idle",
    },
  ];
  return { id: `${giver}_finale`, giver, kind: "finale", cast, shots };
}

const spot = (key: string, outfit: CastSpot["outfit"], role: CastSpot["role"], right: number, front: number, face: CastSpot["face"]): CastSpot => ({
  key,
  outfit,
  role,
  at: "giver",
  off: [right, front],
  face,
});

const FAREWELL: readonly CastSpot[] = [
  spot("fw-a", "local", "local", -1.7, 0.5, "giver"),
  spot("fw-b", "ski", "tourist", 1.8, 0.3, "giver"),
  spot("fw-c", "street", "local", -0.9, -1.5, "player"),
];
const CRITICS: readonly CastSpot[] = [
  spot("cr-a", "street", "local", -1.7, 0.4, "giver"),
  spot("cr-b", "street", "tourist", 1.8, 0.2, "giver"),
  spot("cr-c", "street", "local", -0.9, -1.5, "player"),
];
const COUSINS: readonly CastSpot[] = [
  spot("co-a", "local", "local", -1.7, 0.4, "giver"),
  spot("co-b", "local", "local", 1.8, 0.2, "giver"),
  spot("co-c", "ski", "tourist", -0.9, -1.5, "player"),
];
const GUESTS: readonly CastSpot[] = [
  spot("gu-a", "ski", "tourist", -1.7, 0.5, "giver"),
  spot("gu-b", "ski", "tourist", 1.8, 0.3, "giver"),
  spot("gu-c", "ski", "tourist", -0.9, -1.5, "player"),
];

export const SCENES_MORE: readonly Scene[] = [
  meet(
    "tourist",
    ["Hallo! You! You look like a person who knows where things are.", "wave"],
    ["I am Günther. From Bielefeld. I have been here two hours and found one lamp.", "idle"],
    ["Is it always dark here? Please say no. Please say yes, it is romantic.", "point"],
  ),
  meet(
    "sculptor",
    ["Shh. Do not breathe on it. It is almost finished. Always almost.", "idle"],
    ["Veikko. Sculptor. Snow, mostly. Sometimes more snow.", "idle"],
    ["Stand there. No, there. Yes. Now you are in the composition.", "point"],
  ),
  meet(
    "herder",
    ["Mm. You walk like someone who has lost a reindeer before.", "idle"],
    ["Jouni. Poro herder. Rudolf-Pekka is mine. He disagrees.", "idle"],
    ["Mm. Come back when you can stand still. The reindeer notice.", "point"],
  ),
  meet(
    "guide",
    ["Arctic Wilderness Xtreme Safari. Twelve years. Fully insured. Mostly.", "wave"],
    ["Raimo. Guide. I know every tree out here by its first name.", "idle"],
    ["Stay close to the sleigh. Everybody says that. Everybody leaves.", "point"],
  ),
  finale(
    "tourist",
    FAREWELL,
    "Areena crowd",
    [
      "A bus tomorrow, a party tonight. Who is the man with the souvenir?",
      "That is Günther. He says he is a local. He is not a local.",
      "Danke! Danke, all of you! And my guide, my wonderful guide!",
      "To Günther! May Bielefeld survive his stories!",
      "Take the hat. It says LAPLAND. In three languages. You earned all of them.",
    ],
    "wave",
  ),
  finale(
    "sculptor",
    CRITICS,
    "Critic",
    [
      "The gallery is open. The sheet is still on the main piece.",
      "We have waited in the dark for this. Please. The sheet.",
      "The sheet! Together with my visitor! Now!",
      "It is a snowman. With a nose. It is... very snow.",
      "Take the smock. It has been in contact with art.",
    ],
    "cheer",
  ),
  finale(
    "herder",
    COUSINS,
    "Jouni's cousin",
    [
      "Rudolf-Pekka walked the whole village. Nobody pushed him.",
      "He bowed to the bakery. We do not know why.",
      "Mm. He likes you. He does not like me. This is fine.",
      "The fence will hold until spring. Probably.",
      "Take the coat. It has been in the herd since my father's day.",
    ],
    "point",
  ),
  finale(
    "guide",
    GUESTS,
    "Safari guest",
    [
      "Sausages! A fire! This is the best thing that has happened to me!",
      "I fell off the sleigh twice and I regret nothing.",
      "All present! All! Write it down, nobody has said that before!",
      "Five stars. No, six stars. Is that allowed?",
      "Take the suit. Real guides wear green. I stopped counting the zeros a while ago.",
    ],
    "wave",
  ),
];

/** One cast member of the village, for the promotion scene. */
const VILLAGE: readonly CastSpot[] = [
  spot("vl-a", "street", "local", -1.9, 0.6, "giver"),
  spot("vl-b", "ski", "tourist", 2.0, 0.4, "giver"),
  spot("vl-c", "local", "local", -1.0, -1.6, "player"),
  spot("vl-d", "street", "local", 1.1, -1.7, "player"),
];

/**
 * Played once when every giver's arc is done, at whichever giver the player talks to next (the giver here is only
 * where a replay from the Locals list happens): its lines name their own speakers, so it does not depend on who
 * is standing there.
 */
export const PROMOTION: Scene = {
  id: "legend_promotion",
  giver: "bartender",
  kind: "promotion",
  cast: VILLAGE,
  shots: [
    {
      s: 3.6,
      from: { at: "giver", eye: [6.0, 4.0, 5.5], look: [0, 1.2, 0.6] },
      to: { at: "giver", eye: [5.0, 3.2, 4.6], look: [0, 1.2, 0.6] },
      say: { who: "Sirkka", text: "Word travels fast in a village this small." },
      castAct: "idle",
    },
    {
      s: 3.6,
      from: { at: "giver", eye: [0.6, 1.6, 1.8], look: [-1.9, 1.55, 0.6], fov: 45 },
      to: { at: "giver", eye: [0.4, 1.6, 1.6], look: [-1.9, 1.55, 0.6], fov: 42 },
      say: { who: "Jonna", text: "Every one of the locals has a story with you in it." },
      castAct: "point",
    },
    {
      s: 3.4,
      from: { at: "player", eye: [0.85, 1.9, 1.5], look: [0, 1.6, -2.2], fov: 42 },
      to: { at: "player", eye: [0.8, 1.88, 1.2], look: [0, 1.6, -2.2], fov: 40 },
      say: { who: "Pirjo", text: "Ski school, sauna, fence, fire. You did all of it." },
      castAct: "cheer",
    },
    {
      s: 3.6,
      from: { at: "giver", eye: [-4.5, 2.2, 3.0], look: [0, 1.3, 0.2] },
      to: { at: "giver", eye: [-3.2, 2.0, 4.6], look: [0, 1.3, 0.2] },
      say: { who: "Veikko", text: "I will carve you in snow. Nobody will stop me." },
      castAct: "cheer",
    },
    {
      s: 4.0,
      from: { at: "player", eye: [0.9, 1.7, 3.2], look: [0, 1.7, -2.2], fov: 50 },
      to: { at: "player", eye: [0.6, 1.5, 2.2], look: [0, 2.0, -2.2], fov: 40 },
      say: { who: "Sirkka", text: "From today you are a Legend of Levi." },
      castAct: "cheer",
    },
  ],
};
