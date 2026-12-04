// The shot list. Durations are in beats of the soundtrack (105 BPM) so cuts land on the music.
import { BEAT, type Arrangement, type Cue, type Sfx } from "./audio";
import { Layouts, type V2 } from "./compositor";
import { ARRIVE_T, STEP_T } from "./scenes";
import { bigTitle, caption, credit, placeCard, titleCard, type OverlayItem } from "./overlay";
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
  overlay?: (start: number, end: number) => OverlayItem[];
}

export interface Shot extends ShotDef {
  start: number;
  end: number;
}

/** Time-warp for slow motion: speed drops to `min` between a and b (shot seconds). */
function slowmo(a: number, b: number, min: number, ramp = 0.12) {
  return (st: number) => {
    // integrate speed(t) numerically; cheap enough for a handful of panels
    const n = 48;
    const dt = st / n;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) * dt;
      const k = smooth((t - a) / ramp) * (1 - smooth((t - b) / ramp));
      s += dt * (1 - (1 - min) * k);
    }
    return s;
  };
}

const B = BEAT;
const capAt = B; // captions slam one beat into a montage shot

function cap(text: string, x: number, y: number, rot = -6, color?: string) {
  return (s: number, e: number): OverlayItem[] => [{ start: s + capAt, end: e, build: caption(text, x, y, rot, color), outAt: 0.12 }];
}
function withCredit(base: (s: number, e: number) => OverlayItem[], role: string, name: string, x: number, y: number, at = 0.15) {
  return (s: number, e: number) => [...base(s, e), { start: s + at, end: e, build: credit(role, name, x, y) }];
}

export const ARRANGEMENT: Arrangement = { introEnd: 12, breakStart: 36, breakEnd: 42, finaleStart: 70, end: 88 };

const FREEZE_T = ARRIVE_T + STEP_T;
const YS_FREEZE = 2.0;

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
    layout: [
      [
        [0.035, 0.06],
        [0.965, 0.06],
        [0.965, 0.94],
        [0.035, 0.94],
      ],
    ],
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
    name: "m-kicker",
    beats: 4,
    layout: Layouts.fullBleed(),
    tilt: 0.025,
    panels: [{ scene: "kicker", view: "side", time: slowmo(0.8, 2.05, 0.3) }],
    cues: [[capAt, "slam"]],
    shake: [capAt],
    overlay: withCredit(cap("SEND IT.", 32, 26, -8), "Stunts", "Gravity", 72, 78, 0.9),
  },
  {
    name: "m-apres",
    beats: 4,
    layout: Layouts.split3(),
    slamIn: true,
    panels: [
      { scene: "apres", view: "wide" },
      { scene: "apres", view: "beers", offset: 0.3 },
      { scene: "apres", view: "boots", offset: 0.6 },
    ],
    cues: [[capAt, "slam"]],
    shake: [capAt],
    overlay: cap("APRÈS.", 30, 50, -5),
  },
  {
    name: "m-club",
    beats: 4,
    layout: Layouts.inset(),
    slamIn: true,
    panels: [
      { scene: "club", view: "wide" },
      { scene: "club", view: "sign", frame: true },
    ],
    cues: [[capAt, "slam"]],
    shake: [capAt],
    overlay: withCredit(cap("PARTY.", 30, 30, -7, "#ff4fd8"), "Security", "A very large Finn", 26, 80, 0.7),
  },
  {
    name: "m-sauna",
    beats: 4,
    layout: Layouts.split2(-0.06, 0.5),
    slamIn: true,
    panels: [
      { scene: "sauna", view: "door" },
      { scene: "sauna", view: "dive", offset: 0.35 },
    ],
    cues: [
      [capAt, "slam"],
      [1.25, "splash"],
    ],
    shake: [capAt],
    overlay: withCredit(cap("SAUNA.", 50, 20, -5, "#7fe3ff"), "Hair & make-up", "−27 °C", 74, 82, 0.6),
  },
  {
    name: "m-yardsale",
    beats: 4,
    layout: Layouts.full(),
    tilt: -0.02,
    panels: [
      {
        scene: "yardsale",
        view: "side",
        time: (st) => slowmo(0.4, 0.95, 0.35)(Math.min(st, YS_FREEZE)),
        halftone: (st) => smooth((st - YS_FREEZE) / 0.1),
      },
    ],
    cues: [
      [0.3, "whistle"],
      [1.55, "thud"],
      [YS_FREEZE, "shutter"],
      [YS_FREEZE + 0.05, "slam"],
    ],
    flash: [YS_FREEZE],
    shake: [1.55, YS_FREEZE],
    overlay: (s, e) => [{ start: s + YS_FREEZE + 0.05, end: e, build: caption("REGRET.", 66, 30, -8, "#ff5a3a"), outAt: 0.1 }],
  },
  {
    name: "m-repeat",
    beats: 4,
    layout: Layouts.grid4(),
    slamIn: true,
    panels: [
      { scene: "ski", view: "track", offset: 0.8 },
      { scene: "apres", view: "beers", offset: 1.4 },
      { scene: "club", view: "wide", offset: 0.4 },
      { scene: "gondola", view: "under", offset: 0.6 },
    ],
    cues: [[capAt, "slam"]],
    shake: [capAt],
    overlay: withCredit(cap("REPEAT.", 52, 50, -6), "Trip length", "4 days (allegedly)", 24, 86, 1.1),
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
