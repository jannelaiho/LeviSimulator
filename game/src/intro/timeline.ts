// The shot list. Durations are in beats of the soundtrack (105 BPM) so cuts land on the music.
import { BEAT, type Arrangement, type Cue, type Sfx } from "./audio";
import { Layouts, type V2 } from "./compositor";
import { ARRIVE_T, STEP_T } from "./scenes";
import { bigTitle, caption, counter, credit, eyelids, placeCard, pow, titleCard, type OverlayItem } from "./overlay";
import { BOUNCER_CARD_T, DEER_CARD_T, DUCK_T, FACEPLANT_T } from "./mayhem";
import { smooth } from "./camera";

export interface PanelDef {
  scene: string;
  view: string;
  offset?: number; // scene time = shot time + offset
  time?: (st: number) => number; // custom scene-time mapping (slow-mo, freeze)
  halftone?: (st: number) => number;
  frame?: boolean;
}

export interface ShotDef {
  name: string;
  beats: number;
  layout: V2[][];
  panels: PanelDef[];
  tilt?: number; // radians, whole layout
  slamIn?: boolean; // panels slide in on the cut
  noWhoosh?: boolean;
  cues?: [number, Sfx][]; // seconds into the shot
  flash?: number[]; // seconds into the shot
  shake?: number[]; // seconds into the shot
  drunk?: number | ((st: number) => number); // drunk-vision strength 0..1
  bloom?: number; // hangover glare 0..1
  overlay?: (start: number, end: number) => OverlayItem[];
}

export interface Shot extends ShotDef {
  start: number;
  end: number;
}

const B = BEAT;
const capAt = B; // captions slam one beat into a montage shot

function cap(text: string, x: number, y: number, rot = -6, color?: string) {
  return (s: number, e: number): OverlayItem[] => [{ start: s + capAt, end: e, build: caption(text, x, y, rot, color), outAt: 0.12 }];
}
function withCredit(base: (s: number, e: number) => OverlayItem[], role: string, name: string, x: number, y: number, at = 0.15) {
  return (s: number, e: number) => [...base(s, e), { start: s + at, end: e, build: credit(role, name, x, y) }];
}

export const ARRANGEMENT: Arrangement = { introEnd: 12, breakStart: 36, breakEnd: 42, finaleStart: 94, end: 112 };

const FREEZE_T = ARRIVE_T + STEP_T;
const DUCK_FREEZE = 1.8;
/** A slightly inset rectangle for freeze-frame "photos". */
const TILTED: V2[][] = [
  [
    [0.035, 0.06],
    [0.965, 0.06],
    [0.965, 0.94],
    [0.035, 0.94],
  ],
];

export const SHOTS: ShotDef[] = [
  {
    name: "plane-chase",
    beats: 6,
    layout: Layouts.full(),
    panels: [{ scene: "plane", view: "chase" }],
    noWhoosh: true,
    cues: [[0.2, "plane"]],
    overlay: (s) => [
      {
        start: s + 0.3,
        end: s + 6.2,
        build: placeCard("Kittilä Airport, Finnish Lapland", "67°N  ·  −27 °C", "Local time 14:47. The sun is not coming."),
      },
    ],
  },
  {
    name: "plane-flyover",
    beats: 6,
    layout: Layouts.full(),
    panels: [{ scene: "plane", view: "flyover", offset: 6 * B }],
    cues: [[2 * B, "riser"]],
    overlay: (s, e) => [{ start: s + 1.3, end: e, build: credit("Poro Pictures presents", "A very cold production", 70, 74) }],
  },
  {
    name: "driveby",
    beats: 6,
    layout: Layouts.full(),
    panels: [{ scene: "driveby", view: "roadside" }],
    overlay: (s, e) => [{ start: s + 0.3, end: e, build: credit("Driver", "Pekka (doesn't talk)", 28, 72) }],
  },
  {
    name: "reindeer",
    beats: 6,
    layout: Layouts.full(),
    panels: [{ scene: "reindeer", view: "front" }],
    cues: [
      [0.9, "brake"],
      [2.45, "honk"],
    ],
    overlay: (s, e) => [{ start: s + 2.4, end: e, build: credit("And introducing", "A reindeer — as himself", 32, 24) }],
  },
  {
    name: "arrival",
    beats: 8,
    layout: Layouts.full(),
    panels: [{ scene: "arrival", view: "drive" }],
    overlay: (s, e) => [{ start: s + 0.4, end: e - 0.3, build: credit("Location", "Sirkka, Levi", 70, 26) }],
  },
  {
    name: "stepout",
    beats: 4,
    layout: Layouts.full(),
    panels: [{ scene: "arrival", view: "stepout", offset: ARRIVE_T }],
    cues: [[0.2, "thud"]],
  },
  {
    name: "freeze",
    beats: 6,
    layout: TILTED,
    tilt: -0.03,
    noWhoosh: true,
    panels: [{ scene: "arrival", view: "stepout", time: () => FREEZE_T, halftone: (st) => smooth(st / 0.12) }],
    flash: [0],
    cues: [
      [0, "shutter"],
      [0, "scratch"],
      [0.25, "slam"],
    ],
    shake: [0.25],
    overlay: (s, e) => [{ start: s + 0.15, end: e, build: titleCard("THE VISITOR", "4 days. €400. Zero plan.", "SKILL LEVEL: ??") }],
  },
  {
    name: "m-ski",
    beats: 4,
    layout: Layouts.split2(0.07, 0.48),
    slamIn: true,
    panels: [
      { scene: "gondola", view: "side" },
      { scene: "ski", view: "low" },
    ],
    cues: [[capAt, "slam"]],
    shake: [capAt],
    overlay: cap("SKI.", 50, 78),
  },
  {
    name: "m-shots",
    beats: 6,
    layout: Layouts.full(),
    panels: [{ scene: "shots", view: "drink" }],
    drunk: (st) => 0.05 + (st / (6 * B)) * 0.45,
    cues: [
      ...[0, 1, 2, 3, 4, 5].flatMap((k): [number, Sfx][] => [
        [(k + 0.4) * B, "gulp"],
        [(k + 0.75) * B, "clink"],
      ]),
      [capAt * 0.25, "slam"],
    ],
    shake: [0.75 * B, 1.75 * B, 2.75 * B, 3.75 * B, 4.75 * B, 5.75 * B],
    overlay: (s, e) => [
      { start: s + 0.25 * B, end: e, build: caption("DRINK.", 26, 26, -7), outAt: 0.12 },
      ...["1…", "2…", "3…", "4…", "5…"].map((txt, k) => ({
        start: s + (k + 0.75) * B,
        end: s + (k + 1.75) * B,
        build: counter(txt, 74 + k * 2.5, 70 - k * 4, k > 2 ? "#ff8a3a" : "#ffd400"),
      })),
      { start: s + 5.75 * B, end: e, build: counter("6 + 7?!", 74, 48, "#ff3b3b") },
    ],
  },
  {
    name: "m-bartender",
    beats: 2,
    layout: TILTED,
    tilt: 0.025,
    noWhoosh: true,
    panels: [{ scene: "shots", view: "bartender", time: () => 5.6 * B, halftone: (st) => smooth(st / 0.1) }],
    flash: [0],
    cues: [
      [0, "shutter"],
      [0.15, "slam"],
    ],
    overlay: (s, e) => [{ start: s + 0.08, end: e, build: titleCard("THE BARTENDER", "Has seen things.", "SERVED: 9,412 TOURISTS") }],
  },
  {
    name: "m-chug",
    beats: 4,
    layout: Layouts.split2(-0.05, 0.55),
    slamIn: true,
    drunk: 0.3,
    panels: [
      { scene: "apres-chug", view: "chug" },
      { scene: "apres-chug", view: "chant" },
    ],
    cues: [
      [0, "chant"],
      [B, "chant"],
      [2 * B, "chant"],
      [3 * B, "chant"],
      [0.5, "gulp"],
      [0.9, "gulp"],
      [1.3, "gulp"],
      [1.95, "cheer"],
    ],
    overlay: (s, e) => [
      { start: s + 0.05, end: s + 2 * B, build: pow("JUO!", 74, 26, 8, "#ffd400") },
      { start: s + B, end: s + 3 * B, build: pow("JUO!", 86, 52, -10, "#7fe3ff") },
      { start: s + 2 * B, end: e, build: pow("JUO! JUO!", 70, 80, 6, "#ff7ad9") },
      { start: s + 1.95, end: e, build: counter("BOTTOMS UP!", 28, 84, "#ffffff") },
    ],
  },
  {
    name: "m-dance",
    beats: 4,
    layout: Layouts.split3(),
    slamIn: true,
    drunk: 0.4,
    panels: [
      { scene: "apres-table", view: "table" },
      { scene: "apres-table", view: "wide", offset: 0.4 },
      { scene: "club", view: "wide", offset: 0.6 },
    ],
    cues: [[capAt, "slam"]],
    shake: [capAt],
    overlay: withCredit(cap("DANCE.", 30, 46, -5, "#ff4fd8"), "Choreography", "Ski boots", 76, 88, 0.7),
  },
  {
    name: "m-brawl",
    beats: 4,
    layout: Layouts.inset(),
    drunk: 0.4,
    panels: [
      { scene: "brawl", view: "wide" },
      { scene: "brawl", view: "counter", frame: true },
    ],
    cues: [
      [0.45, "splash"],
      [capAt, "slam"],
      [1.1, "punch"],
      [1.3, "punch"],
      [1.6, "crash"],
      [1.65, "thud"],
      [2.0, "punch"],
    ],
    shake: [1.1, 1.65, 2.0],
    overlay: (s, e) => [
      { start: s + 0.45, end: s + 1.3, build: pow("SPLOSH!", 80, 40, 9, "#ffd400") },
      { start: s + capAt, end: e, build: caption("FIGHT.", 28, 24, -7, "#ff5a3a"), outAt: 0.12 },
      { start: s + 1.1, end: s + 1.7, build: pow("POW!", 46, 46, -12) },
      { start: s + 1.65, end: e, build: pow("CLONK!", 34, 70, 10, "#7fe3ff") },
      { start: s + 2.0, end: e, build: pow("THWACK!", 60, 30, -6, "#ff7ad9") },
    ],
  },
  {
    name: "m-duck",
    beats: 4,
    layout: Layouts.fullBleed(),
    tilt: -0.02,
    drunk: (st) => (st < DUCK_FREEZE ? 0.35 : 0),
    panels: [
      {
        scene: "brawl",
        view: "duck",
        time: (st) => (st < 0.67 ? 2.0 + st * 0.9 : Math.min(DUCK_T, 2.6 + (st - 0.67) * 0.25)),
        halftone: (st) => smooth((st - DUCK_FREEZE) / 0.1),
      },
    ],
    flash: [DUCK_FREEZE],
    cues: [
      [1.2, "whoosh"],
      [DUCK_FREEZE, "shutter"],
      [DUCK_FREEZE + 0.02, "bell"],
    ],
    shake: [DUCK_FREEZE],
    overlay: (s, e) => [{ start: s + DUCK_FREEZE + 0.05, end: e, build: caption("ROUND 1", 50, 22, -5, "#ffffff") }],
  },
  {
    name: "m-bouncer",
    beats: 4,
    layout: Layouts.full(),
    drunk: 0.5,
    panels: [{ scene: "bouncer", view: "toss" }],
    cues: [
      [0.85, "whistle"],
      [1.6, "thud"],
      [1.62, "splash"],
    ],
    shake: [1.6],
    overlay: (s, e) => [
      { start: s + 0.85, end: s + 1.6, build: pow("OUT!", 30, 30, -10, "#ff5a3a") },
      { start: s + 1.62, end: e, build: pow("FLUMP!", 70, 66, 8) },
    ],
  },
  {
    name: "m-bouncer-card",
    beats: 2,
    layout: TILTED,
    tilt: -0.025,
    noWhoosh: true,
    panels: [{ scene: "bouncer", view: "bouncer", time: () => BOUNCER_CARD_T, halftone: (st) => smooth(st / 0.1) }],
    flash: [0],
    cues: [
      [0, "shutter"],
      [0.15, "slam"],
    ],
    overlay: (s, e) => [{ start: s + 0.08, end: e, build: titleCard("THE BOUNCER", "140 kg. Zero words.", "SMILED ONCE (1998)") }],
  },
  {
    name: "m-snowmobile",
    beats: 4,
    layout: Layouts.split2(0.06, 0.5),
    slamIn: true,
    drunk: 0.55,
    panels: [
      { scene: "snowmobile", view: "front" },
      { scene: "snowmobile", view: "side", offset: 0.4 },
    ],
    cues: [[0, "engine"]],
    overlay: (s, e) => [
      { start: s + 0.3, end: e, build: pow("BRAAAP!", 24, 30, -8, "#ffd400") },
      { start: s + 0.7, end: e, build: credit("Vehicle", "Borrowed (stolen)", 72, 84) },
    ],
  },
  {
    name: "m-deer-card",
    beats: 2,
    layout: TILTED,
    tilt: 0.025,
    noWhoosh: true,
    panels: [{ scene: "snowmobile", view: "deer", time: () => DEER_CARD_T, halftone: (st) => smooth(st / 0.1) }],
    flash: [0],
    cues: [
      [0, "shutter"],
      [0.15, "slam"],
    ],
    overlay: (s, e) => [{ start: s + 0.08, end: e, build: titleCard("THE REINDEER", "Holds grudges.", "REMEMBERS YOUR TAXI") }],
  },
  {
    name: "m-blackout",
    beats: 4,
    layout: Layouts.full(),
    drunk: (st) => 0.6 + Math.min(0.4, st * 0.2),
    panels: [{ scene: "kebab", view: "side" }],
    cues: [
      [0.4, "snore"],
      [FACEPLANT_T + 0.2, "thud"],
      [FACEPLANT_T + 0.22, "splash"],
      [FACEPLANT_T + 0.3, "slam"],
    ],
    shake: [FACEPLANT_T + 0.2],
    overlay: (s, e) => [
      { start: s + 0.5, end: s + FACEPLANT_T + 0.2, build: pow("Zzz…", 62, 28, 6, "#b8c8ff") },
      { start: s + FACEPLANT_T + 0.2, end: e, build: pow("SPLAT!", 66, 62, -8, "#fff4e0") },
      { start: s + FACEPLANT_T + 0.3, end: e, build: eyelids(0.42) },
      { start: s + FACEPLANT_T + 0.3, end: e, build: caption("BLACKOUT.", 50, 50, -5, "#ffffff") },
    ],
  },
  {
    name: "m-morning",
    beats: 4,
    layout: Layouts.full(),
    drunk: 0.22,
    bloom: 1,
    panels: [{ scene: "morning", view: "close" }],
    cues: [
      [0.1, "slurp"],
      [1.25, "groan"],
      [2 * B, "slam"],
    ],
    shake: [2 * B],
    overlay: (s, e) => [
      { start: s + 0.15, end: e, build: placeCard("Day 2. 11:58.", "Energy 3% · Wallet €12", "One ski. The other ski: unknown.", 40) },
      { start: s + 2 * B, end: e, build: caption("REGRET.", 70, 70, -7, "#ff5a3a") },
    ],
  },
  {
    name: "m-repeat",
    beats: 4,
    layout: Layouts.grid4(),
    slamIn: true,
    drunk: 0.3,
    panels: [
      { scene: "shots", view: "drink", offset: 2.2 * B },
      { scene: "brawl", view: "wide", offset: 1.5 },
      { scene: "apres-table", view: "table", offset: 0.5 },
      { scene: "snowmobile", view: "side", offset: 0.9 },
    ],
    cues: [[capAt, "slam"]],
    shake: [capAt],
    overlay: withCredit(cap("REPEAT.", 52, 50, -6), "Trip length", "4 days (allegedly)", 24, 90, 1.1),
  },
  {
    name: "finale",
    beats: 18,
    layout: Layouts.full(),
    panels: [{ scene: "finale", view: "sweep" }],
    cues: [
      [10 * B, "boom"],
      [10 * B + 0.3, "slam"],
    ],
    shake: [10 * B, 10 * B + 0.3],
    overlay: (s, e) => [{ start: s + 10 * B, end: e + 1, build: bigTitle("LEVI", "SIMULATOR", "A Lapland ski trip you won't remember") }],
  },
];

export interface Timeline {
  shots: Shot[];
  total: number;
  cues: Cue[];
  items: OverlayItem[];
  flashes: number[];
  shakes: number[];
}

export function buildTimeline(): Timeline {
  let t = 0;
  const shots: Shot[] = [];
  const cues: Cue[] = [];
  const items: OverlayItem[] = [];
  const flashes: number[] = [];
  const shakes: number[] = [];
  for (const d of SHOTS) {
    const s: Shot = { ...d, start: t, end: t + d.beats * BEAT };
    shots.push(s);
    if (!d.noWhoosh && t > 0) cues.push({ t, sfx: "whoosh" });
    for (const [dt, sfx] of d.cues ?? []) cues.push({ t: t + dt, sfx });
    for (const f of d.flash ?? []) flashes.push(t + f);
    for (const k of d.shake ?? []) shakes.push(t + k);
    if (d.overlay) items.push(...d.overlay(s.start, s.end));
    t = s.end;
  }
  return { shots, total: t, cues, items, flashes, shakes };
}

/** Rotate a normalised polygon about the page centre, correcting for aspect ratio. */
export function tiltPoly(poly: V2[], angle: number, aspect: number): V2[] {
  if (!angle) return poly;
  const c = Math.cos(angle), s = Math.sin(angle);
  return poly.map(([x, y]) => {
    const dx = (x - 0.5) * aspect, dy = y - 0.5;
    return [(dx * c - dy * s) / aspect + 0.5, dx * s + dy * c + 0.5] as V2;
  });
}
