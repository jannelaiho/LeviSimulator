/**
 * Interior layouts as plain data (no three.js): rooms, doors, furniture props, collision, seats,
 * interaction points, NPC spots and lights. Deterministic from (kind, id, footprint), so the sim
 * (collision) and the renderer (meshes) agree and saves / multiplayer stay reproducible.
 *
 * Local frame: metres, y up, the main room is centred on the origin, the street door is on the
 * south wall (+z) and the player spawns just inside facing north (-z, yaw 0).
 * Prop yaw: rotation about +y of an object whose front faces -z (yaw PI = faces south, -PI/2 = east).
 */
import { faceCounters } from "./counterFaces";
import type { InteractionSpot } from "../world/spots";
import { arena } from "./arena";
import { venueStyle, type VenueStyle } from "../sim/venueStyle"; // (venues)
import { clubConcept, type ClubConcept } from "../sim/clubs"; // (clubs)
import { CLUB_BUILDERS } from "./clubs"; // (clubs) one floor plan per club concept
import { TUIKKU_ENABLED } from "../flags";
import { isTuikku, tuikkuLayout } from "./tuikku"; // (tuikku) the panorama restaurant's own floor plan
import { MEET_ID, meetLayout } from "./meetroom"; // (meetroom) the conference room in your hotel's conference wing

export type InteriorKind = "bar" | "club" | "restaurant" | "cafe" | "hotel" | "shop" | "rental" | "sauna" | "cabin";

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}
export interface Room extends Rect {
  name: string;
  h: number;
  floor: string;
  wall: string;
  ceil: string;
  /** horizontal log grooves on the walls */
  logs?: boolean;
  outdoor?: boolean;
  /** visible but not walkable (kitchen behind the pass) */
  closed?: boolean;
}
/** Opening in a wall. axis "x" = the wall runs along x (north/south wall). */
export interface Opening {
  x: number;
  z: number;
  axis: "x" | "z";
  w: number;
  /** bottom / top of the hole: 0..2.1 for doors, e.g. 1..2 for a serving hatch */
  y0: number;
  y1: number;
  walk: boolean;
  exit?: boolean;
  /** door leaf colour (doors only) */
  color?: string;
  /** (saunaseat) a real hinged leaf, closed until someone walks through: swings toward +z (axis "x") / +x (axis "z") for 1, the other way for -1 */
  swing?: 1 | -1;
}
export interface Platform extends Rect {
  h: number;
}
export interface Seat {
  x: number;
  z: number;
  yaw: number;
  /** seat surface height */
  y: number;
  type: "stool" | "chair" | "sofa" | "bench" | "bed" | "armchair";
}
export type PointKind =
  | "exit"
  | "bar"
  | "counter"
  | "dance"
  | "stage"
  | "bed"
  | "kiuas"
  | "jukebox"
  | "toilet"
  | "lift"
  | "avanto"
  | "minibar"
  | "dryer"
  | "window"
  | "vip"
  | "rack"
  | "boots"
  | "salmiakki"
  | "fridge"
  | "party"
  | "tv"
  | "fire"
  | "bell"
  | "towel"
  | "shelf"
  | "dj"
  | "band"
  | "mosh"
  /** (venues) club coat check, gas-station slot machine, pub quiz board, song book, crab tank */
  | "coat"
  | "slots"
  | "quiz"
  | "songbook"
  | "tank"
  /** (clubs) club signature spots (interiors/clubFx.ts) */
  | "danceoff"
  | "photo"
  | "roundbell"
  | "luge"
  | "bassbin"
  | "bottle"
  /** (meetroom) Kokoustila Poro: stand-up screen, whiteboard, flip chart, conference phone, coffee + pulla (interiors/meetroom.ts) */
  | "screen"
  | "whiteboard"
  | "flipchart"
  | "speakerphone"
  | "pulla";
export interface Point {
  kind: PointKind;
  x: number;
  z: number;
  r: number;
  label: string;
  /** for "lift": target position + yaw */
  to?: { x: number; z: number; yaw: number };
  /** a counter's or machine's customer side, when the room's solids show it (counterFaces.ts) */
  spot?: InteractionSpot;
}
export type SpotAct =
  | "staff"
  | "sit"
  | "stand"
  | "drink"
  | "talk"
  | "dance"
  | "queue"
  | "dj"
  | "sing"
  | "phone"
  | "sauna"
  | "steam"
  /** live band at the arena (interiors/arena.ts, band.ts) */
  | "mic"
  | "guitar"
  | "bass"
  | "drums"
  | "keys";
export interface Spot {
  x: number;
  z: number;
  yaw: number;
  act: SpotAct;
  /** appears when occupancy >= p (0 = always) */
  p: number;
  seat?: number;
  y?: number;
  role: string;
  outfit?:
    | "ski"
    | "street"
    | "local"
    | "staff"
    | "dark"
    | "towel"
    /** (clubs) student overalls (haalarit), all-black techno, glam VIP, 90s tracksuit (interiors/life.ts) */
    | "haalari"
    | "black"
    | "glam"
    | "retro";
  /** (clubs) dance style for "dance" spots (life.ts dancePose: 0 fist pump, 1 wave, 2 robot, 3 techno stomp, 4 disco point, 5 humppa hop) */
  dance?: number;
  /** a standing extra left out on low graphics (never a seated one: seat claims must agree on every client) */
  lowOff?: boolean;
}
export interface Prop {
  t: string;
  x: number;
  z: number;
  y?: number;
  yaw?: number;
  w?: number;
  d?: number;
  h?: number;
  c?: string;
  c2?: string;
  n?: number;
  s?: string;
}
export interface LightDef {
  x: number;
  y: number;
  z: number;
  color: string;
  i: number;
  dist: number;
  /** fire / candle flicker, "disco" moving colour */
  fx?:
    | "flicker"
    | "disco"
    | "pulse"
    /** (clubs) white strobe on the beat / moving coloured head swept over the floor (interiors/index.ts) */
    | "strobe"
    | "sweep";
}

export interface InteriorLayout {
  id: string;
  kind: InteriorKind;
  name: string;
  greeting: string;
  seed: number;
  rooms: Room[];
  openings: Opening[];
  platforms: Platform[];
  solids: Rect[];
  seats: Seat[];
  points: Point[];
  spots: Spot[];
  props: Prop[];
  lights: LightDef[];
  hemi: { sky: string; ground: string; i: number };
  background: string;
  spawn: { x: number; z: number; yaw: number };
  /** default music style for the procedural soundtrack */
  music: string;
  /** (venues) establishment style (src/sim/venueStyle.ts): picks the menu, staff lines and decor */
  style?: VenueStyle;
  /** (clubs) nightclub concept (sim/clubs.ts): picks the menu, crowd, light show and signature spots */
  concept?: ClubConcept;
}

// ------------------------------------------------------------------ rng
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
export class Rand {
  constructor(private s: number) {
    this.s = s >>> 0 || 1;
  }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
  pick<T>(a: readonly T[]): T {
    return a[Math.floor(this.next() * a.length)];
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
}

const PI = Math.PI;
const H_PI = PI / 2;
/**
 * Yaw for a prop against a wall, facing into the room. north/south = the direction it faces
 * (south: on the north wall), east/west = the wall it stands on (east: on the east wall, faces west).
 */
export const FACE = { north: 0, south: PI, east: H_PI, west: -H_PI } as const;

// ------------------------------------------------------------------ builder helper
export class L {
  rooms: Room[] = [];
  openings: Opening[] = [];
  platforms: Platform[] = [];
  solids: Rect[] = [];
  seats: Seat[] = [];
  points: Point[] = [];
  spots: Spot[] = [];
  props: Prop[] = [];
  lights: LightDef[] = [];
  constructor(public r: Rand) {}

  room(name: string, x0: number, z0: number, x1: number, z1: number, h: number, floor: string, wall: string, ceil: string, extra: Partial<Room> = {}): Room {
    const room: Room = { name, x0, z0, x1, z1, h, floor, wall, ceil, ...extra };
    this.rooms.push(room);
    return room;
  }
  door(x: number, z: number, axis: "x" | "z", w = 1.0, color = "#6b4a2e", exit = false): void {
    this.openings.push({ x, z, axis, w, y0: 0, y1: 2.15, walk: true, exit, color });
  }
  hatch(x: number, z: number, axis: "x" | "z", w: number, y0: number, y1: number): void {
    this.openings.push({ x, z, axis, w, y0, y1, walk: false });
  }
  solid(cx: number, cz: number, w: number, d: number): void {
    this.solids.push({ x0: cx - w / 2, z0: cz - d / 2, x1: cx + w / 2, z1: cz + d / 2 });
  }
  /** Solid sized for a prop rotated by yaw (90° multiples). */
  solidYaw(cx: number, cz: number, w: number, d: number, yaw: number): void {
    const q = Math.round(yaw / H_PI) & 1;
    this.solid(cx, cz, q ? d : w, q ? w : d);
  }
  prop(t: string, x: number, z: number, o: Partial<Prop> = {}): Prop {
    const p: Prop = { t, x, z, ...o };
    this.props.push(p);
    return p;
  }
  seat(x: number, z: number, yaw: number, y: number, type: Seat["type"]): number {
    this.seats.push({ x, z, yaw, y, type });
    return this.seats.length - 1;
  }
  point(kind: PointKind, x: number, z: number, r: number, label: string, to?: Point["to"]): void {
    this.points.push({ kind, x, z, r, label, to });
  }
  spot(x: number, z: number, yaw: number, act: SpotAct, p: number, role: string, o: Partial<Spot> = {}): void {
    this.spots.push({ x, z, yaw, act, p, role, ...o });
  }
  light(x: number, y: number, z: number, color: string, i: number, dist: number, fx?: LightDef["fx"]): void {
    this.lights.push({ x, y, z, color, i, dist, fx });
  }
  /** Seat with an optional seated NPC. */
  seatNpc(x: number, z: number, yaw: number, y: number, type: Seat["type"], p: number, role = "patron", act: SpotAct = "sit", outfit?: Spot["outfit"]): number {
    const i = this.seat(x, z, yaw, y, type);
    this.spot(x, z, yaw, act, p, role, { seat: i, outfit });
    return i;
  }
  /** Table with chairs around (2 or 4), candle, optional fur on chairs. */
  table(
    x: number,
    z: number,
    n: 2 | 4,
    opts: { round?: boolean; fur?: boolean; candle?: boolean; chair?: string; top?: string; pBase?: number; role?: string } = {},
  ): void {
    const round = opts.round ?? true;
    const size = n === 2 ? 0.75 : 1.0;
    this.prop(round ? "roundTable" : "table", x, z, { w: size, d: size, c: opts.top ?? "#7a5230" });
    this.solid(x, z, size * 0.85, size * 0.85);
    if (opts.candle !== false) this.prop("candle", x + 0.05, z - 0.04, { y: 0.76 });
    const dirs: [number, number][] =
      n === 2
        ? [
            [0, 1],
            [0, -1],
          ]
        : [
            [0, 1],
            [0, -1],
            [1, 0],
            [-1, 0],
          ];
    const off = size / 2 + 0.38;
    for (const [dx, dz] of dirs) {
      const cx = x + dx * off;
      const cz = z + dz * off;
      const yaw = Math.atan2(dx, dz); // face the table centre
      this.prop("chair", cx, cz, { yaw, c: opts.chair ?? "#5b3b22", s: opts.fur ? "fur" : "" });
      this.seatNpc(cx, cz, yaw, 0.47, "chair", (opts.pBase ?? 0.15) + this.r.next() * 0.8, opts.role ?? "patron");
    }
  }
  build(
    kind: InteriorKind,
    id: string,
    name: string,
    greeting: string,
    seed: number,
    extra: Pick<InteriorLayout, "hemi" | "background" | "spawn" | "music">,
  ): InteriorLayout {
    return {
      id,
      kind,
      name,
      greeting,
      seed,
      rooms: this.rooms,
      openings: this.openings,
      platforms: this.platforms,
      solids: this.solids,
      seats: this.seats,
      points: this.points,
      spots: this.spots,
      props: this.props,
      lights: this.lights.slice(0, 4),
      ...extra,
    };
  }
}

/** Seated pose seat height for stools etc. */
export const STOOL_Y = 0.76;

// ------------------------------------------------------------------ public API
export interface LayoutInput {
  id: string;
  kind: InteriorKind;
  name: string;
  /** footprint area in m² (0 = unknown) */
  area: number;
  /** "your hotel" etc. */
  own?: boolean;
  /** (venues) establishment style; derived from kind + name when absent */
  style?: VenueStyle;
}

export function makeLayout(inp: LayoutInput): InteriorLayout {
  // (venues) the establishment style (après bar / pub / karaoke / pizza place / kiosk ...) shapes the room
  const style = inp.style ?? venueStyle(inp.kind, inp.name);
  const lay = makeLayoutKind({ ...inp, style });
  lay.style = style;
  faceCounters(lay);
  return lay;
}

function makeLayoutKind(inp: LayoutInput): InteriorLayout {
  const seed = hashStr(inp.id + ":" + inp.kind);
  const r = new Rand(seed);
  // size proportional to the building footprint, within sensible limits
  const sz = (lo: number, hi: number, k: number) => Math.round(Math.min(hi, Math.max(lo, inp.area > 0 ? Math.sqrt(inp.area) * k : (lo + hi) / 2)) * 2) / 2;
  if (TUIKKU_ENABLED && inp.kind === "restaurant" && isTuikku(inp.name)) return tuikkuLayout(inp, r, seed); // (tuikku)
  if (inp.id === MEET_ID) return meetLayout(inp, r, seed); // (meetroom)
  switch (inp.kind) {
    case "bar":
      return bar(inp, r, seed, sz(12, 17, 0.6), sz(9.5, 12.5, 0.45));
    case "club":
      if (/areena|arena/i.test(inp.name)) return arena(inp, r, seed); // live band hall (interiors/arena.ts)
      if (CLUB_BUILDERS) {
        // (clubs) every nightclub is its own place (sim/clubs.ts): disco / techno warehouse / après lodge
        const concept = clubConcept(inp.name);
        const lay = CLUB_BUILDERS[concept](inp, r, seed);
        lay.concept = concept;
        return lay;
      }
      return club(inp, r, seed, sz(15, 19, 0.55), sz(12, 14, 0.45)); // (clubs) the old shared club, kept as a fallback
    case "restaurant":
      // (venues) a karaoke bar is a bar; pizza / burger places get the grill; café-restaurants the café
      if (inp.style === "karaoke") return bar(inp, r, seed, sz(13, 17, 0.6), sz(10, 12.5, 0.45));
      if (inp.style === "fastfood") return fastfood(inp, r, seed, sz(10, 13, 0.5), sz(8.5, 10, 0.4), false);
      if (inp.style === "cafe") return restaurant(inp, r, seed, sz(9, 12, 0.5), sz(8, 9.5, 0.4), true);
      return restaurant(inp, r, seed, sz(11, 16, 0.55), sz(9, 12, 0.42), false);
    case "cafe":
      if (inp.style === "kiosk") return fastfood(inp, r, seed, sz(10, 12, 0.5), sz(8.5, 9.5, 0.4), true); // (venues) petrol-station grill
      return restaurant(inp, r, seed, sz(9, 12, 0.5), sz(8, 9.5, 0.4), true);
    case "hotel":
      return hotel(inp, r, seed, sz(12, 16, 0.4), sz(10, 12, 0.35));
    case "sauna":
      return sauna(inp, r, seed);
    case "rental":
      return rental(inp, r, seed, sz(11, 14, 0.5), sz(9, 10, 0.4));
    case "shop":
      return shop(inp, r, seed, sz(13, 17, 0.45), sz(11, 14, 0.4));
    case "cabin":
      return cabin(inp, r, seed);
  }
}

// shared bits ------------------------------------------------------------
export function exitDoor(l: L, x: number, D: number, w = 1.5, color = "#5a3a22"): void {
  l.door(x, D / 2, "x", w, color, true);
  l.point("exit", x, D / 2 - 0.45, 0.8, "Go back outside");
  l.prop("doormat", x, D / 2 - 0.7, { w: w + 0.2, d: 0.8 });
  l.prop("exitSign", x, D / 2 - 0.06, { y: 2.45, yaw: 0 });
}
function windowsOn(l: L, x0: number, x1: number, z: number, yaw: number, n: number, y = 1.0): void {
  for (let i = 0; i < n; i++) {
    const x = x0 + ((i + 0.5) / n) * (x1 - x0);
    l.prop("window", x, z, { yaw, y, w: 1.2, h: 1.2 });
  }
}
function windowsOnZ(l: L, x: number, z0: number, z1: number, yaw: number, n: number, y = 1.0): void {
  for (let i = 0; i < n; i++) {
    const z = z0 + ((i + 0.5) / n) * (z1 - z0);
    l.prop("window", x, z, { yaw, y, w: 1.2, h: 1.2 });
  }
}
function toiletRoom(l: L, x0: number, z0: number, x1: number, z1: number, doorZ: number, h: number): void {
  // small WC on the east side of the main room (door in its west wall)
  l.room("WC", x0, z0, x1, z1, h, "#cfd6d8", "#e8ecec", "#f4f4f4");
  l.door(x0, doorZ, "z", 0.9, "#38506b");
  l.prop("sign", x0 - 0.06, doorZ - 0.85, { y: 1.9, yaw: FACE.east, s: "WC", c: "#ffffff", c2: "#2a3c55", w: 0.5, h: 0.3 });
  const tx = x1 - 0.45;
  const tz = (z0 + z1) / 2;
  l.prop("toilet", tx, tz, { yaw: FACE.east });
  l.solid(tx, tz, 0.7, 0.5);
  l.point("toilet", tx - 0.5, tz, 1.0, "Use the toilet");
  l.prop("sink", (x0 + x1) / 2, z0 + 0.3, { yaw: FACE.south });
  l.solid((x0 + x1) / 2, z0 + 0.25, 0.6, 0.45);
  l.prop("mirror", (x0 + x1) / 2, z0 + 0.03, { y: 1.5, yaw: FACE.south });
  l.prop("tubeLights", (x0 + x1) / 2, (z0 + z1) / 2, { y: h - 0.02, w: 2.4, d: z1 - z0, n: 1 });
}

// ------------------------------------------------------------------ BAR
/**
 * Bars come in three styles (venues): the après-ski barn (long beer-hall tables, boots and helmets by the
 * door, a stage and a dance floor), the pub (dark wood, booths, a beer list, an open-mic corner) and the
 * karaoke bar (a wide stage with lyric screens, sofas facing it). All keep the counter, the games room
 * (darts / arm wrestling), the WC and a "stage" point (karaoke night in events/karaoke.ts finds it).
 */
function bar(inp: LayoutInput, r: Rand, seed: number, W: number, D: number): InteriorLayout {
  const l = new L(r);
  const style = inp.style === "pub" || inp.style === "karaoke" ? inp.style : "apres";
  const pub = style === "pub",
    kara = style === "karaoke";
  const h = kara ? 3.6 : 3.4;
  const wood = pub ? r.pick(["#4e3220", "#553522", "#4a2f1d"]) : r.pick(["#8a5a35", "#7d5232", "#94633b"]);
  if (kara) l.room("Bar", -W / 2, -D / 2, W / 2, D / 2, h, "#1d1626", r.pick(["#2e2140", "#2a1d3a", "#33204a"]), "#120c1a");
  else l.room("Bar", -W / 2, -D / 2, W / 2, D / 2, h, pub ? "#3a2416" : "#5e3d24", wood, pub ? "#2e1c10" : "#4b2f1b", { logs: !pub });
  const doorX = -W / 2 + 2.6;
  exitDoor(l, doorX, D);
  // coat hooks by the door
  l.prop("coatRack", -W / 2 + 0.15, D / 2 - 1.1, { yaw: FACE.west, n: 3 }); // (bargames) shorter: the games-room door is next to it

  // --- bar counter along the north wall
  const cx0 = -W / 2;
  const cx1 = Math.min(-W / 2 + 1.2 + W * 0.5, W / 2 - (kara ? 5.6 : 4.2));
  const cz = -D / 2 + 2.1;
  const L_ = cx1 - cx0;
  l.prop("counter", (cx0 + cx1) / 2, cz, {
    w: L_,
    d: 0.7,
    h: 1.1,
    c: kara ? "#241a30" : pub ? "#3e2414" : "#6a3f22",
    c2: kara ? "#ff3fa4" : pub ? "#24150b" : "#3b2414",
  });
  l.solid((cx0 + cx1) / 2, cz, L_, 0.75);
  l.solid(cx1 - 0.3, (-D / 2 + cz) / 2, 0.6, cz + D / 2); // flap closing the staff area
  l.prop("backbar", (cx0 + cx1) / 2 + 0.3, -D / 2 + 0.25, { w: L_ - 1.2, h: 2.4, c2: kara ? "#3a1d4a" : undefined });
  l.prop("taps", (cx0 + cx1) / 2 + 0.6, cz - 0.1, { y: 1.1, n: pub ? 8 : 4 });
  l.prop("sign", (cx0 + cx1) / 2 + 0.3, -D / 2 + 0.08, {
    y: 2.85,
    w: 2.6,
    h: 0.55,
    s: inp.name.toUpperCase().slice(0, 22),
    c: kara ? "#ff9ad8" : "#ffcf6a",
    c2: kara ? "#1a0e24" : "#2a1608",
    yaw: FACE.south,
  });
  for (let i = 0; i < 3; i++) l.prop("pendant", cx0 + 1.3 + (i * (L_ - 2)) / 2, cz, { y: h, c: pub ? "#9adf8a" : kara ? "#ff9ad8" : "#ffb347" });
  const nStools = Math.max(4, Math.floor((L_ - 1.2) / 0.85));
  for (let i = 0; i < nStools; i++) {
    const sx = cx0 + 1.0 + i * ((L_ - 1.6) / (nStools - 1));
    l.prop("stool", sx, cz + 0.85, { c: pub ? "#4a2a18" : "#2b2b2b" });
    l.seatNpc(sx, cz + 0.85, 0, STOOL_Y, "stool", i === 1 || i === nStools - 2 ? 2 : 0.05 + r.next() * 0.75, "regular"); // two stools stay free for you
  }
  l.point("bar", (cx0 + cx1) / 2, cz + 0.85, Math.max(1.6, L_ / 2), "Order at the bar");
  l.spot((cx0 + cx1) / 2 - 0.8, -D / 2 + 1.15, PI, "staff", 0, "bartender", { outfit: "staff" });
  l.spot(cx0 + 1.2, -D / 2 + 1.15, PI, "staff", 0.55, "bartender", { outfit: "staff" });
  // standing drinkers at the end of the bar
  l.spot(cx1 + 0.6, cz + 0.3, H_PI + 0.4, "drink", 0.3, pub ? "local" : "skier", { outfit: pub ? "local" : "ski" });
  l.spot(cx1 + 0.9, cz + 1.2, PI * 0.8, "talk", 0.45, "skier", { outfit: "ski" });

  // --- stage (NE corner): après = band / karaoke stage, pub = small open-mic corner, karaoke = wide stage with lyric screens
  const sw = kara ? 5.2 : pub ? 2.6 : 3.4;
  const sd = kara ? 3.0 : pub ? 2.0 : 2.6;
  const sx0 = W / 2 - sw;
  const sz1 = -D / 2 + sd;
  const scx = (sx0 + W / 2) / 2;
  l.platforms.push({ x0: sx0, z0: -D / 2, x1: W / 2, z1: sz1, h: 0.35 });
  l.prop("stage", scx, (-D / 2 + sz1) / 2, { w: W / 2 - sx0, d: sz1 + D / 2, h: 0.35 });
  l.prop("micStand", scx, sz1 - 0.8, { y: 0.35 });
  l.prop("speaker", sx0 + 0.4, -D / 2 + 0.45, { y: 0.35, yaw: PI });
  l.prop("speaker", W / 2 - 0.4, -D / 2 + 0.45, { y: 0.35, yaw: PI });
  if (kara) {
    // lyric screen on the back wall + a monitor facing the singer, song book on a lectern
    l.prop("lyricScreen", scx, -D / 2 + 0.06, { y: 1.15, w: 3.2, h: 1.5, yaw: FACE.south });
    l.prop("sign", scx, -D / 2 + 0.1, { y: 1.9, w: 3.0, h: 1.3, s: "♪ LEVI, LEVI, OI LEVI ♪", c: "#ffffff", c2: "#1a2a8a", yaw: FACE.south });
    l.prop("monitor", scx, sz1 - 0.25, { y: 0.35, yaw: PI });
    l.prop("neon", scx, -D / 2 + 0.07, { y: 3.05, s: "KARAOKE", c: "#ff3fa4", w: 3.0, h: 0.6, yaw: FACE.south });
    l.prop("stageLights", scx, sz1 - 0.3, { y: h - 0.05, w: sw - 0.6 });
  } else l.prop("neon", scx, -D / 2 + 0.07, { y: pub ? 2.5 : 2.6, s: "KARAOKE", c: "#ff3fa4", w: pub ? 1.8 : 2.2, h: 0.5, yaw: FACE.south }); // pink KARAOKE: karaoke night points players at it
  l.point("stage", scx, sz1 - 0.9, kara ? 2.0 : 1.5, pub ? "Open-mic karaoke" : "Grab the mic (karaoke)");
  l.spot(scx + 0.3, sz1 - 1.0, 0, "sing", 0.7, "singer", { y: 0.35, outfit: "ski" });

  // --- in front of the stage: dance floor (après, karaoke) or booths (pub)
  const dx = W / 2 - (kara ? 2.6 : 2.1);
  const dz = -D / 2 + sd + (kara ? 1.9 : 2.0);
  if (pub) {
    // two high-backed wooden booths
    for (const s of [-1, 1]) {
      const bx = dx + s * 0.72;
      l.prop("booth", bx, dz, { w: 1.2, c: wood, c2: "#2a1a10" });
      l.solid(bx, dz, 1.2, 0.7);
      l.solid(bx, dz - 0.95, 1.2, 0.2);
      l.solid(bx, dz + 0.95, 1.2, 0.2);
      l.seatNpc(bx, dz - 0.62, PI, 0.45, "bench", 0.2 + r.next() * 0.6, "local");
      l.seatNpc(bx, dz + 0.62, 0, 0.45, "bench", 0.3 + r.next() * 0.6, "regular");
      l.prop("candle", bx, dz, { y: 0.76 });
    }
    l.prop("pendant", dx, dz, { y: h, c: "#9adf8a" });
  } else {
    l.prop("rug", dx, dz, { w: kara ? 3.8 : 3.4, d: kara ? 2.6 : 3.2, c: kara ? "#2a1a3a" : "#3a2b2b", c2: kara ? "#ff3fa4" : "#c49a5a", y: 0.005 });
    l.point("dance", dx, dz, 1.7, kara ? "Dance like nobody's filming" : "Dance in ski boots");
    for (let i = 0; i < (kara ? 4 : 6); i++)
      l.spot(dx + r.range(-1.2, 1.2), dz + r.range(-1.0, 1.0), r.range(-PI, PI), "dance", 0.35 + i * 0.1, "dancer", {
        outfit: r.chance(0.6) ? "ski" : "street",
      });
  }
  l.light(pub ? dx : scx, h - 0.4, pub ? dz : sz1 - 0.6, pub ? "#ffb35a" : "#ff6fb8", pub ? 3 : 5, 9, pub ? undefined : "disco");

  // --- west wall: fireplace with fur armchairs (après, pub); karaoke: a long sofa facing the stage
  const fz = Math.min(0.6, D / 2 - 3.2);
  if (!kara) {
    l.prop("fireplace", -W / 2 + 0.45, fz, { yaw: FACE.west });
    l.solid(-W / 2 + 0.45, fz, 0.9, 1.8);
    l.prop("antlers", -W / 2 + 0.06, fz, { y: 2.6, yaw: FACE.west });
    for (const s of [-1, 1]) {
      const ax = -W / 2 + 2.2;
      const az = fz + s * 1.0;
      const yaw = H_PI - s * 0.5;
      l.prop("armchair", ax, az, { yaw, c: pub ? "#3a4a2a" : "#6b2f2a" });
      l.prop("fur", ax, az, { yaw, y: 0.45 });
      l.seatNpc(ax, az, yaw, 0.45, "armchair", 0.25 + r.next() * 0.5, "local");
    }
    l.light(-W / 2 + 1.0, 0.9, fz, "#ff8a2a", 7, 10, "flicker");
  } else {
    l.prop("sofa", -W / 2 + 0.5, fz, { yaw: -H_PI, w: 2.6, c: "#6a1a4a" });
    l.solid(-W / 2 + 0.5, fz, 0.8, 2.6);
    for (let i = 0; i < 3; i++) l.seatNpc(-W / 2 + 0.65, fz - 0.8 + i * 0.8, -H_PI, 0.45, "sofa", 0.15 + i * 0.25, "patron");
    l.prop("coffeeTable", -W / 2 + 1.6, fz, { w: 0.7, d: 1.2 });
    l.solid(-W / 2 + 1.6, fz, 0.7, 1.2);
    l.prop("songbook", -W / 2 + 1.6, fz - 0.2, { y: 0.45 });
    l.point("songbook", -W / 2 + 2.3, fz, 1.0, "Browse the song book");
    l.prop("neon", -W / 2 + 0.07, fz, { y: 2.4, s: "♪ SING IT ♪", c: "#5ef0ff", w: 1.8, h: 0.5, yaw: FACE.west });
    l.light(-W / 2 + 1.5, 2.6, fz, "#9a4bff", 4, 8, "pulse");
  }

  // --- tables in the south half: après = long beer-hall tables with benches (one table dancer), others = round tables
  const tz = D / 2 - 2.4;
  if (style === "apres") {
    const x0 = -W / 2 + 4.3,
      x1 = W / 2 - 2.3;
    const n = Math.max(1, Math.floor((x1 - x0 + 0.7) / 3.1));
    const len = Math.min(3.0, (x1 - x0 - (n - 1) * 0.7) / n);
    const off = (x1 - x0 - (n * len + (n - 1) * 0.7)) / 2;
    for (let i = 0; i < n; i++) {
      const x = x0 + off + len / 2 + i * (len + 0.7);
      l.prop("longTable", x, tz, { w: len, d: 0.8, c: "#7a5230" });
      l.solid(x, tz, len, 0.8);
      for (const s of [-1, 1]) {
        l.prop("bench", x, tz + s * 0.68, { w: len, d: 0.32 });
        l.solid(x, tz + s * 0.68, len, 0.3);
        for (let k = 0; k < 3; k++)
          l.seatNpc(
            x - len / 2 + 0.45 + k * ((len - 0.9) / 2),
            tz + s * 0.68,
            s > 0 ? 0 : PI,
            0.45,
            "bench",
            0.1 + r.next() * 0.8,
            r.chance(0.6) ? "skier" : "patron",
          );
      }
      for (let k = 0; k < 3; k++) l.prop("candle", x - len / 3 + (k * len) / 3, tz + 0.05, { y: 0.76 });
    }
    // a table dancer (in ski boots, obviously)
    l.spot(x0 + off + len / 2 + 0.3, tz, PI * 0.9, "dance", 0.6, "dancer", { y: 0.78, outfit: "ski" });
  } else {
    const txs: number[] = [];
    for (let x = -W / 2 + 4.6; x < W / 2 - 2.0; x += 2.9) txs.push(x);
    txs.forEach((x, i) =>
      l.table(x, i % 2 ? tz - 0.5 : tz, i % 2 ? 2 : 4, {
        round: kara || r.chance(0.5),
        top: kara ? "#2a2030" : "#4e3020",
        chair: kara ? "#3a2a4a" : "#3e2414",
        pBase: 0.1,
      }),
    );
  }
  if (D > 10.5) l.table(-W / 2 + 4.0, fz + 0.2, 2, { pBase: 0.3 });

  // --- walls
  l.prop("tv", W / 2 - 0.07, 0.4, { y: 2.2, yaw: FACE.east, w: 1.6, h: 0.9 });
  l.point("tv", W / 2 - 1.2, 0.4, 1.3, pub ? "Watch the ski jumping" : "Watch the ski racing");
  if (!kara) {
    l.prop("wallSkis", W / 2 - 0.08, -D / 2 + 3.4, { y: 1.9, yaw: FACE.east, c: "#d0302a" });
    l.prop("wallSkis", -W / 2 + 0.08, -D / 2 + 3.2, { y: 2.0, yaw: FACE.west, c: "#2a6fdb" });
    l.prop("antlers", W / 2 - 0.06, -0.8 + 3, { y: 2.6, yaw: FACE.east });
  }
  l.prop("antlers", 1.2, D / 2 - 0.06, { y: 2.6, yaw: 0 });
  if (pub) {
    // chalkboard beer list + barrels between the counter and the open-mic corner, a pub-quiz board
    const mx = (cx1 + sx0) / 2;
    l.prop("menuBoard", mx, -D / 2 + 0.07, { y: 1.45, yaw: FACE.south, w: Math.min(2.0, sx0 - cx1 - 0.4), h: 1.0, s: "pub" });
    l.point("quiz", mx, -D / 2 + 1.3, 0.9, "Read the beer list (and the pub-quiz board)");
    l.prop("barrel", cx1 + 0.45, -D / 2 + 0.45, {});
    l.prop("barrel", cx1 + 0.45, -D / 2 + 0.45, { y: 0.92 });
    l.solid(cx1 + 0.45, -D / 2 + 0.45, 0.75, 0.75);
    l.prop("stringLights", 0, 0, { y: h - 0.25, w: W - 0.6, d: D - 0.6, n: 3, c: "#ffcf8a" });
  } else if (!kara) {
    l.prop("pelt", (cx1 + sx0) / 2, -D / 2 + 0.05, { y: 1.8, yaw: PI });
    l.prop("stringLights", 0, 0, { y: h - 0.25, w: W - 0.6, d: D - 0.6, n: 5, c: "#ffd27a" });
  } else l.prop("stringLights", 0, 0, { y: h - 0.25, w: W - 0.6, d: D - 0.6, n: 4, c: "#ff9ad8" });
  if (style === "apres") {
    // ski boots and helmets by the door: nobody skis in after the third beer
    const bx0 = doorX + 1.2;
    l.prop("bootRow", bx0 + 1.0, D / 2 - 0.25, { w: 2.0, n: 6 });
    l.solid(bx0 + 1.0, D / 2 - 0.2, 2.0, 0.4);
    windowsOn(l, bx0 + 2.4, W / 2 - 1.5, D / 2 - 0.05, 0, 2, 1.1);
    l.prop("neon", -W / 2 + 0.07, -D / 2 + 4.8, { y: 2.3, s: "APRÈS!", c: "#5ef0ff", w: 1.6, h: 0.5, yaw: FACE.west });
  } else windowsOn(l, -W / 2 + 4, W / 2 - 1.5, D / 2 - 0.05, 0, 2, 1.1);
  // jukebox
  l.prop("jukebox", W / 2 - 0.5, D / 2 - 2.8, { yaw: FACE.east });
  l.solid(W / 2 - 0.45, D / 2 - 2.8, 0.7, 1.0);
  l.point("jukebox", W / 2 - 1.2, D / 2 - 2.8, 1.0, "Jukebox: change the music");
  // WC behind the east wall
  toiletRoom(l, W / 2, D / 2 - 4.6, W / 2 + 2.2, D / 2 - 0.8, D / 2 - 1.6, 2.6);
  // (bargames) games room behind the west wall: dartboard + oche, arm-wrestling table
  gamesRoom(l, W, D, kara ? "#6a4a5a" : wood);

  l.light(-1, h - 0.3, 0, kara ? "#c89aff" : pub ? "#ffb070" : "#ffc27a", pub ? 4 : 5, 14);
  l.light((cx0 + cx1) / 2, h - 0.5, cz + 0.5, "#ffb35a", 4, 9);
  const greet = kara
    ? "Karaoke bar! Someone is murdering a power ballad. The crowd is helping."
    : pub
      ? "A proper pub: dark wood, eight taps, a dartboard and a man who has been 'just leaving' since 1998."
      : "Après-ski! Someone is dancing on a table in ski boots.";
  return l.build("bar", inp.id, inp.name, greet, seed, {
    hemi: kara
      ? { sky: "#c08ae8", ground: "#2a1838", i: 0.85 }
      : pub
        ? { sky: "#e8b07a", ground: "#2a160c", i: 0.6 }
        : { sky: "#ffcf9a", ground: "#3a2416", i: 0.75 },
    background: kara ? "#08040c" : "#120a06",
    spawn: { x: doorX, z: D / 2 - 2.1, yaw: 0 },
    music: kara ? "eurodance" : pub ? "boogie" : "schlager",
  });
}

/**
 * (bargames) Small games room off a bar's west wall (door between the fireplace and the coat rack):
 * a dartboard on its north wall with the oche 2.37 m in front, and a table where a large local waits
 * for arm-wrestling challengers. Props "dartboard" / "oche" / "armTable" are found by
 * src/interiors/darts.ts and armwrestle.ts; the wrestler and the darts local are NPC spots.
 */
function gamesRoom(l: L, W: number, D: number, wood: string): void {
  const zd = D / 2 - 2.5;
  const x1 = -W / 2,
    x0 = x1 - 4.2;
  const z0 = zd - 3.6,
    z1 = zd + 1.9;
  const h = 2.9;
  l.room("Games", x0, z0, x1, z1, h, "#5e3d24", wood, "#4b2f1b", { logs: true });
  l.door(x1, zd, "z", 1.0, "#5a3a22");
  l.prop("sign", x1 + 0.07, zd, { y: 2.45, yaw: FACE.west, s: "DARTS", c: "#ffcf6a", c2: "#2a1608", w: 0.9, h: 0.28 });
  // darts lane along the west side
  const bx = x0 + 1.3;
  l.prop("dartboard", bx, z0 + 0.02, { y: 1.73, yaw: FACE.south });
  l.prop("sign", bx + 0.85, z0 + 0.03, { y: 1.95, w: 0.5, h: 0.62, s: "301", c: "#f4f4f0", c2: "#1d2a22", yaw: FACE.south });
  l.prop("oche", bx, z0 + 2.37, { w: 0.7 });
  l.prop("pendant", bx + 0.9, z0 + 1.6, { y: h, c: "#ffe2a8" }); // off the throwing line
  l.spot(bx + 1.0, z0 + 2.85, -0.35, "drink", 0, "darts local", { outfit: "local" });
  // arm-wrestling table on the east side (chairs west / east, the local sits west facing east)
  const tx = x1 - 1.35,
    tz = z0 + 1.3;
  l.prop("armTable", tx, tz, { w: 0.75, d: 0.75, c: "#5a3820" });
  l.solid(tx, tz, 0.64, 0.64);
  l.prop("chair", tx - 0.755, tz, { yaw: -H_PI, c: "#4a2f1b" });
  l.prop("chair", tx + 0.755, tz, { yaw: H_PI, c: "#4a2f1b" });
  l.seatNpc(tx - 0.755, tz, -H_PI, 0.47, "chair", 0, "arm wrestler", "sit", "local");
  l.seat(tx + 0.755, tz, H_PI, 0.47, "chair");
  l.prop("pendant", tx, tz, { y: h, c: "#ffb347" });
  l.prop("antlers", x0 + 0.06, z0 + 3.2, { y: 2.2, yaw: FACE.west });
  l.prop("pelt", x0 + 2.6, z1 - 0.05, { y: 1.9, yaw: 0 });
}

// ------------------------------------------------------------------ CLUB
function club(inp: LayoutInput, r: Rand, seed: number, W: number, D: number): InteriorLayout {
  const l = new L(r);
  const h = 4.2;
  l.room("Club", -W / 2, -D / 2, W / 2, D / 2, h, "#17141c", "#1d1826", "#0d0b10");
  const doorX = -W / 2 + 3.5;
  exitDoor(l, doorX, D, 1.6, "#202020");
  l.prop("neon", doorX, D / 2 - 0.07, { y: 2.9, s: "EXIT → SNOW", c: "#36ff7a", w: 1.6, h: 0.35, yaw: 0 });

  // --- LED dance floor
  const fx0 = -3,
    fx1 = 3,
    fz0 = -D / 2 + 3.2,
    fz1 = fz0 + 5;
  l.prop("ledFloor", (fx0 + fx1) / 2, (fz0 + fz1) / 2, { w: fx1 - fx0, d: fz1 - fz0 });
  l.point("dance", 0, (fz0 + fz1) / 2, 2.6, "Hit the dance floor");
  for (let i = 0; i < 16; i++)
    l.spot(r.range(fx0 + 0.4, fx1 - 0.4), r.range(fz0 + 0.4, fz1 - 0.4), r.range(-PI, PI), "dance", i < 3 ? 0.1 + i * 0.1 : 0.25 + i * 0.045, "dancer", {
      outfit: r.chance(0.5) ? "street" : "ski",
    });
  l.prop("mirrorBall", 0, (fz0 + fz1) / 2, { y: h - 0.6 });
  l.prop("beams", 0, (fz0 + fz1) / 2, { y: h - 0.15, n: 6 });
  l.prop("lasers", 0, -D / 2 + 0.6, { y: h - 0.4, yaw: PI, n: 12 }); // (venues) green laser fan from above the DJ

  // --- DJ booth (north wall centre)
  l.platforms.push({ x0: -2.6, z0: -D / 2, x1: 2.6, z1: -D / 2 + 2.2, h: 0.5 });
  l.solid(0, -D / 2 + 1.1, 5.2, 2.2);
  l.prop("djBooth", 0, -D / 2 + 1.1, { w: 5.2, d: 2.2 });
  l.prop("ledWall", 0, -D / 2 + 0.06, { y: 1.0, w: 6.5, h: 2.8 });
  l.spot(0, -D / 2 + 1.0, PI, "dj", 0, "DJ", { y: 0.5, outfit: "dark" });
  l.point("dj", 0, -D / 2 + 2.8, 1.2, "Request a song from the DJ");
  for (const s of [-1, 1]) l.prop("speaker", s * 3.5, -D / 2 + 0.5, { h: 2.0, yaw: PI });

  // --- bar along the west wall
  const bx = -W / 2 + 2.0;
  const bz0 = -D / 2 + 2.5,
    bz1 = D / 2 - 3.6;
  l.prop("counter", bx, (bz0 + bz1) / 2, { w: bz1 - bz0, d: 0.7, h: 1.1, yaw: H_PI, c: "#24202c", c2: "#ff2fae" });
  l.solid(bx, (bz0 + bz1) / 2, 0.75, bz1 - bz0);
  l.solid((-W / 2 + bx) / 2, bz0 - 0.2, bx + W / 2, 0.4);
  l.solid((-W / 2 + bx) / 2, bz1 + 0.2, bx + W / 2, 0.4);
  l.prop("backbar", -W / 2 + 0.25, (bz0 + bz1) / 2, { w: bz1 - bz0 - 0.6, h: 2.4, yaw: FACE.west, c2: "#3a1d4a" });
  l.prop("neon", -W / 2 + 0.07, (bz0 + bz1) / 2, { y: 3.1, s: "SHOTS SHOTS", c: "#ff3b3b", w: 2.6, h: 0.5, yaw: FACE.west });
  const nSt = Math.floor((bz1 - bz0 - 0.6) / 0.85);
  for (let i = 0; i < nSt; i++) {
    const sz = bz0 + 0.5 + i * 0.85;
    l.prop("stool", bx + 0.75, sz, { c: "#c0c0c8" });
    l.seatNpc(bx + 0.75, sz, FACE.east, STOOL_Y, "stool", 0.1 + r.next() * 0.8, "clubber");
  }
  l.point("bar", bx + 0.9, (bz0 + bz1) / 2, (bz1 - bz0) / 2, "Order at the bar");
  l.spot(-W / 2 + 1.1, (bz0 + bz1) / 2, -H_PI, "staff", 0, "bartender", { outfit: "staff" });
  l.spot(-W / 2 + 1.1, bz0 + 1.2, -H_PI, "staff", 0.5, "bartender", { outfit: "staff" });

  // --- VIP area (NE corner), roped off
  const vx0 = W / 2 - 4.6,
    vz1 = -D / 2 + 4.4;
  l.platforms.push({ x0: vx0, z0: -D / 2, x1: W / 2, z1: vz1, h: 0.3 });
  l.solid((vx0 + W / 2) / 2, (-D / 2 + vz1) / 2, W / 2 - vx0 + 0.3, vz1 + D / 2 + 0.3);
  l.prop("vipArea", (vx0 + W / 2) / 2, (-D / 2 + vz1) / 2, { w: W / 2 - vx0, d: vz1 + D / 2, h: 0.3 });
  l.prop("sofa", W / 2 - 0.55, -D / 2 + 2.2, { yaw: FACE.east, w: 3.0, c: "#5a1030", y: 0.3 });
  for (let i = 0; i < 3; i++) l.seatNpc(W / 2 - 0.6, -D / 2 + 1.2 + i, FACE.east, 0.75, "sofa", 0.15 + i * 0.25, "VIP", "sit");
  l.prop("champagne", W / 2 - 1.7, -D / 2 + 2.2, { y: 0.3 });
  l.prop("neon", W / 2 - 0.07, -D / 2 + 2.2, { y: 2.7, s: "VIP", c: "#ffd700", w: 1.2, h: 0.5, yaw: FACE.east });
  l.point("vip", vx0 - 0.5, -D / 2 + 2.6, 1.2, "Try to get into the VIP area");
  l.point("vip", W / 2 - 2.4, vz1 + 0.5, 1.2, "Try to get into the VIP area");
  l.spot(vx0 - 0.5, vz1 + 0.4, PI * 0.75, "stand", 0, "bouncer", { outfit: "dark" });

  // --- toilets with a queue (east side corridor)
  const tx0 = W / 2,
    tx1 = W / 2 + 3.2,
    tz0 = D / 2 - 6.2,
    tz1 = D / 2 - 0.6;
  l.room("Toilets", tx0, tz0, tx1, tz1, 3.0, "#2a2a30", "#3a3f48", "#202024");
  l.door(tx0, tz1 - 1.0, "z", 1.0, "#303030");
  l.prop("sign", tx0 - 0.06, tz1 - 2.0, { y: 2.0, yaw: FACE.east, s: "WC", c: "#ffffff", c2: "#222", w: 0.5, h: 0.3 });
  for (let i = 0; i < 2; i++) {
    const sz = tz0 + 0.7 + i * 1.3;
    l.prop("stall", tx1 - 0.8, sz, { yaw: FACE.east, s: i === 0 ? "OCCUPIED" : "OUT OF ORDER" });
    l.solid(tx1 - 0.8, sz, 1.6, 1.25);
  }
  l.point("toilet", tx0 + 1.1, tz0 + 1.3, 1.1, "Knock on the toilet door");
  l.point("toilet", tx0 + 1.1, tz1 - 1.0, 0.9, "Join the toilet queue");
  for (let i = 0; i < 6; i++)
    l.spot(tx0 + 1.0 + (i % 2) * 0.15, tz0 + 2.1 + i * 0.6, 0, "queue", i < 2 ? 0 : 0.1 + i * 0.13, "toilet queue", {
      outfit: r.chance(0.5) ? "street" : "ski",
    });
  l.prop("mirror", tx0 + 0.03, tz0 + 0.8, { y: 1.5, yaw: FACE.west });
  l.prop("tubeLights", (tx0 + tx1) / 2, (tz0 + tz1) / 2, { y: 2.98, w: 2.4, d: tz1 - tz0, n: 2 });

  // --- high tables by the entrance side
  for (let i = 0; i < 3; i++) {
    const x = 1.0 + i * 2.6;
    const z = D / 2 - 2.2;
    l.prop("highTable", x, z, {});
    l.solid(x, z, 0.6, 0.6);
    l.spot(x + 0.5, z + 0.2, H_PI + 0.3, "drink", 0.2 + i * 0.2, "clubber", { outfit: "street" });
    l.spot(x - 0.5, z - 0.1, -H_PI, "talk", 0.3 + i * 0.2, "clubber", { outfit: "ski" });
  }
  l.spot(-W / 2 + 4.0, D / 2 - 1.5, PI * 0.3, "phone", 0.3, "clubber", { outfit: "street" });

  // --- (venues) coat check (narikka) in the south-west corner by the entrance
  const ccx = -W / 2 + 1.45,
    ccz0 = D / 2 - 3.0,
    ccz1 = D / 2 - 0.5;
  l.prop("counter", ccx, (ccz0 + ccz1) / 2, { w: ccz1 - ccz0, d: 0.6, h: 1.05, yaw: H_PI, c: "#24202c", c2: "#ffd23a" });
  l.solid(ccx, (ccz0 + ccz1) / 2, 0.65, ccz1 - ccz0);
  l.solid((-W / 2 + ccx) / 2, ccz0 - 0.15, ccx + W / 2, 0.3);
  l.prop("coatRack", -W / 2 + 0.15, (ccz0 + ccz1) / 2, { yaw: FACE.west, n: 6 });
  l.prop("neon", -W / 2 + 0.07, (ccz0 + ccz1) / 2, { y: 2.6, s: "NARIKKA €3", c: "#ffd23a", w: 1.8, h: 0.4, yaw: FACE.west });
  l.spot(-W / 2 + 0.75, (ccz0 + ccz1) / 2 - 0.3, -H_PI, "stand", 0, "coat check", { outfit: "dark" });
  l.point("coat", ccx + 0.75, (ccz0 + ccz1) / 2, 1.0, "Hand in your jacket at the coat check");

  l.light(-4, h - 0.3, -1, "#ff2fae", 6, 12, "disco");
  l.light(4, h - 0.3, -1, "#2fd6ff", 6, 12, "disco");
  l.light(0, h - 0.5, 2.5, "#9a4bff", 5, 12, "pulse");
  l.light(bx, 2.6, (bz0 + bz1) / 2, "#ff9ad8", 3, 7);
  return l.build("club", inp.id, inp.name, "Bass so loud the snow outside is vibrating. Someone is wearing sunglasses. It's polar night.", seed, {
    hemi: { sky: "#6a4c9a", ground: "#100818", i: 0.45 },
    background: "#050308",
    spawn: { x: doorX, z: D / 2 - 2.1, yaw: 0 },
    music: "techno",
  });
}

// ------------------------------------------------------------------ RESTAURANT / CAFE
function restaurant(inp: LayoutInput, r: Rand, seed: number, W: number, D: number, cafe: boolean): InteriorLayout {
  const l = new L(r);
  const h = 3.2;
  const wall = cafe ? r.pick(["#e9dcc6", "#dfe6e0", "#efe3d0"]) : r.pick(["#9a6a42", "#a87b52", "#8b5e3a"]);
  l.room(cafe ? "Café" : "Dining room", -W / 2, -D / 2, W / 2, D / 2, h, cafe ? "#b08560" : "#6d4528", wall, cafe ? "#f2ece2" : "#5a3a22", { logs: !cafe });
  const doorX = W / 2 - 2.4;
  exitDoor(l, doorX, D, 1.4);

  // kitchen behind the north wall, visible through the pass
  const kx1 = cafe ? -0.5 : 0.5;
  l.room("Kitchen", -W / 2, -D / 2 - 3, kx1, -D / 2, 3.0, "#8a9094", "#d8dcdc", "#e8e8e8", { closed: true });
  const passX = (-W / 2 + kx1) / 2;
  l.hatch(passX, -D / 2, "x", 2.4, 1.0, 2.0);
  l.prop("pass", passX, -D / 2, { w: 2.4 });
  l.solid(passX, -D / 2 + 0.25, 2.6, 0.5);
  l.prop("kitchen", passX, -D / 2 - 1.5, { w: kx1 + W / 2 });
  l.spot(passX - 0.4, -D / 2 - 0.9, PI, "staff", 0, "chef", { outfit: "staff" });
  l.spot(passX + 0.9, -D / 2 - 1.8, H_PI, "staff", 0.4, "chef", { outfit: "staff" });
  l.light(passX, 2.2, -D / 2 - 1.0, "#ffb070", 4, 7);

  // counter with menu board (north-east)
  const cx0 = kx1 + 0.8,
    cx1 = W / 2 - 0.6,
    cz = -D / 2 + 1.9;
  l.prop("counter", (cx0 + cx1) / 2, cz, { w: cx1 - cx0, d: 0.7, h: 1.05, c: cafe ? "#f0f0f0" : "#5a3a22", c2: cafe ? "#7aa0a8" : "#2c1a0e" });
  l.solid((cx0 + cx1) / 2, cz, cx1 - cx0, 0.75);
  l.solid(cx1 + 0.3, (cz - D / 2) / 2, 0.6, cz + D / 2);
  l.solid(cx0 - 0.4, (cz - D / 2) / 2 + 0.2, 0.5, cz + D / 2);
  l.prop("menuBoard", (cx0 + cx1) / 2, -D / 2 + 0.07, { y: 1.75, yaw: FACE.south, w: 2.2, h: 1.1, s: inp.style ?? inp.kind }); // (venues) the style's menu
  if (cafe) {
    l.prop("pastryCase", (cx0 + cx1) / 2 - 0.5, cz, { y: 1.05 });
    l.prop("coffeeMachine", cx1 - 0.6, -D / 2 + 0.35, { y: 0.9, yaw: FACE.south });
  } else l.prop("register", cx1 - 0.6, cz, { y: 1.05 });
  l.prop("backShelf", (cx0 + cx1) / 2, -D / 2 + 0.25, { w: cx1 - cx0 - 0.4, h: 0.9 });
  l.point("counter", (cx0 + cx1) / 2, cz + 0.9, Math.max(1.4, (cx1 - cx0) / 2), cafe ? "Order coffee & pulla" : "Order food");
  l.spot((cx0 + cx1) / 2, -D / 2 + 1.1, PI, "staff", 0, cafe ? "barista" : "waiter", { outfit: "staff" });
  l.spot(cx0 + 0.6, cz + 1.0, 0, "phone", 0.6, "hungry skier", { outfit: "ski" });

  // tables
  const rows = cafe ? [D / 2 - 2.0, -0.2] : [D / 2 - 2.0, 0.2];
  // (venues) restaurants: fur-lined wooden booths along the west wall (by the windows) instead of the first table column
  if (!cafe) {
    for (const z of rows) {
      const bx = -W / 2 + 0.75;
      l.prop("booth", bx, z, { w: 1.2, c: "#6b4428", c2: "#8a6a4a" });
      l.prop("fur", bx, z - 0.62, { yaw: PI, y: 0.42 });
      l.solid(bx, z, 1.2, 0.7);
      l.solid(bx, z - 0.95, 1.2, 0.2);
      l.solid(bx, z + 0.95, 1.2, 0.2);
      l.seatNpc(bx, z - 0.62, PI, 0.45, "bench", 0.15 + r.next() * 0.6, "patron");
      l.seatNpc(bx, z + 0.62, 0, 0.45, "bench", 0.2 + r.next() * 0.6, "patron");
      l.prop("candle", bx, z, { y: 0.76 });
      l.prop("pendant", bx, z, { y: h, c: "#ffcf80" });
    }
  }
  for (const z of rows) {
    for (let x = cafe ? -W / 2 + 1.8 : -W / 2 + 3.3; x < W / 2 - 1.0; x += cafe ? 2.6 : 2.8) {
      if (Math.abs(x - doorX) < 1.3 && z > D / 2 - 3) continue;
      l.table(x, z, r.chance(0.5) ? 4 : 2, { round: cafe, fur: !cafe || r.chance(0.3), top: cafe ? "#d9c7a8" : "#6b4428", pBase: 0.1 });
    }
  }
  if (!cafe) {
    // (venues) seafood: crab tank instead of the fireplace, nets and floats; Asian fusion: paper lanterns, noren at the pass
    const sea = inp.style === "seafood",
      asia = inp.style === "asian";
    for (let x = -W / 2 + 3.3; x < W / 2 - 1.0; x += 2.8) l.prop(asia ? "paperLantern" : "pendant", x, D / 2 - 2.0, { y: h, c: "#ffcf80" });
    if (asia) for (let x = -W / 2 + 3.3; x < W / 2 - 1.0; x += 2.8) l.prop("paperLantern", x, 0.2, { y: h });
    l.prop(sea ? "fishNet" : "antlers", -W / 2 + 0.06, 0, { y: 2.3, yaw: FACE.west, w: 2.4 });
    l.prop(sea ? "fishNet" : "pelt", W / 2 - 0.05, 0.4, { y: 1.7, yaw: FACE.east, w: 1.6 });
    if (sea) {
      l.prop("crabTank", W / 2 - 0.45, -1.8, { yaw: FACE.east });
      l.solid(W / 2 - 0.45, -1.8, 0.9, 1.8);
      l.point("tank", W / 2 - 1.3, -1.8, 1.0, "Look at the king crabs");
      l.light(W / 2 - 1.0, 1.2, -1.8, "#5ac8ff", 3, 7);
    } else {
      l.prop("fireplace", W / 2 - 0.45, -1.8 + 0.0, { yaw: FACE.east });
      l.solid(W / 2 - 0.45, -1.8, 0.9, 1.8);
      l.light(W / 2 - 1.0, 0.9, -1.8, "#ff8a2a", 5, 9, "flicker");
    }
    if (asia) l.prop("noren", passX, -D / 2 + 0.05, { y: 2.0, w: 2.4 });
  } else {
    l.prop("bookshelf", -W / 2 + 0.25, D / 2 - 1.8, { yaw: FACE.west });
    l.solid(-W / 2 + 0.25, D / 2 - 1.8, 0.5, 1.4);
    l.prop("plant", W / 2 - 0.5, D / 2 - 0.6, {});
    l.solid(W / 2 - 0.5, D / 2 - 0.6, 0.5, 0.5);
    for (let x = -W / 2 + 2; x < W / 2; x += 3) l.prop("pendant", x, -0.2, { y: h, c: "#fff0c8" });
  }
  windowsOnZ(l, -W / 2 + 0.05, -D / 2 + 1, D / 2 - 3, FACE.west, 2, 1.0);
  windowsOn(l, -W / 2 + 1, doorX - 1.2, D / 2 - 0.05, 0, 2, 1.0);
  l.prop("stringLights", 0, 0.5, { y: h - 0.2, w: W - 1, d: D - 3, n: 3, c: "#fff0b0" });
  l.light(-1, h - 0.4, 1.0, cafe ? "#fff1d6" : "#ffc07a", cafe ? 6 : 4.5, 14);
  l.light((cx0 + cx1) / 2, h - 0.5, cz, "#ffd8a0", 3, 8);
  if (cafe) l.light(-W / 2 + 2, 2.4, D / 2 - 2, "#ffd8a0", 2.5, 8);
  return l.build(
    inp.kind as InteriorKind,
    inp.id,
    inp.name,
    cafe
      ? "Warm, quiet, cinnamon. A Finn is silently reading a newspaper."
      : inp.style === "seafood"
        ? "Garlic butter and sea air. Three king crabs in the tank are judging your choices."
        : inp.style === "asian"
          ? "Paper lanterns, a ramen steam cloud and a chef who learned sushi from a reindeer herder."
          : "It smells of reindeer, butter and wet wool socks.",
    seed,
    {
      hemi: { sky: cafe ? "#fff2dc" : "#ffd2a0", ground: "#3a2818", i: cafe ? 1.0 : 0.75 },
      background: "#140c06",
      spawn: { x: doorX, z: D / 2 - 2.1, yaw: 0 },
      music: cafe ? "jazz" : "tango",
    },
  );
}

// ------------------------------------------------------------------ (venues) FAST FOOD / KIOSK
/**
 * Pizza / burger / sub places and the petrol-station grill kiosk: tiled floor, a long counter with a
 * lit menu board over the grill line, plastic booths along the west wall, a window ledge with stools,
 * a drinks fridge. The kiosk adds slot machines and a shelf of motor oil and salmiakki.
 */
function fastfood(inp: LayoutInput, r: Rand, seed: number, W: number, D: number, kiosk: boolean): InteriorLayout {
  const l = new L(r);
  const h = 3.2;
  const n = inp.name.toLowerCase();
  const pizza = /pitsa|pizza/.test(n),
    burger = /burger|kuningas/.test(n);
  const [main, trim] = kiosk ? ["#d12a2a", "#f4f4f4"] : pizza ? ["#2e6b3a", "#d12a2a"] : burger ? ["#d12a2a", "#ffd23a"] : ["#2e8a3a", "#ffd23a"];
  l.room("Grilli", -W / 2, -D / 2, W / 2, D / 2, h, kiosk ? "#cfd2cc" : "#d8c8a8", kiosk ? "#eceee8" : pizza ? "#f2dcb0" : "#f4ecd8", "#f6f6f2");
  const doorX = W / 2 - 2.0;
  exitDoor(l, doorX, D, 1.4, "#9ab8c8");

  // --- counter (north) with the grill line and a lit menu board behind it
  const cx0 = -W / 2 + 1.0,
    cx1 = W / 2 - 1.6,
    cz = -D / 2 + 2.0;
  const cmid = (cx0 + cx1) / 2;
  l.prop("counter", cmid, cz, { w: cx1 - cx0, d: 0.7, h: 1.05, c: main, c2: "#f0f0f0" });
  l.solid(cmid, cz, cx1 - cx0, 0.75);
  l.solid((-W / 2 + cx0) / 2, (cz - D / 2) / 2 + 0.2, cx0 + W / 2, cz + D / 2 + 0.3);
  l.solid((cx1 + W / 2) / 2, (cz - D / 2) / 2 + 0.2, W / 2 - cx1, cz + D / 2 + 0.3);
  const gw = Math.min(3.4, cx1 - cx0 - (pizza ? 2.0 : 0.8));
  const gx = pizza ? cx1 - gw / 2 - 0.2 : cmid;
  l.prop("grill", gx, -D / 2 + 0.45, { w: gw, yaw: FACE.south });
  if (pizza) l.prop("pizzaOven", cx0 + 0.6, -D / 2 + 0.7, { yaw: FACE.south });
  l.prop("menuBoard", cmid, -D / 2 + 0.07, {
    y: 2.3,
    yaw: FACE.south,
    w: Math.min(2.8, cx1 - cx0 - 0.4),
    h: 0.85,
    s: kiosk ? "kiosk" : "fastfood",
    c: trim,
    c2: "lit",
  });
  l.prop("register", cx1 - 0.5, cz, { y: 1.05 });
  l.prop("hotCase", cx0 + 0.8, cz, { y: 1.05 });
  l.point("counter", cmid, cz + 0.9, Math.max(1.4, (cx1 - cx0) / 2), kiosk ? "Order at the kiosk" : "Order at the counter");
  l.spot(gx, -D / 2 + 1.15, 0, "staff", 0, "chef", { outfit: "staff" });
  l.spot(cx1 - 0.5, -D / 2 + 1.3, PI, "staff", 0, "waiter", { outfit: "staff" });
  l.spot(cmid - 0.3, cz + 1.2, 0, "queue", 0.3, "hungry skier", { outfit: "ski" });
  l.spot(cmid - 0.4, cz + 1.9, 0.2, "queue", 0.55, "hungry skier", { outfit: r.chance(0.5) ? "street" : "ski" });
  l.spot(cmid + 0.5, cz + 2.4, -0.3, "phone", 0.75, "hungry skier", { outfit: "street" });
  l.prop("tubeLights", 0, 0, { y: h - 0.05, w: W - 2, d: D - 2, n: 3 });

  // --- plastic booths along the west wall
  for (let z = -D / 2 + 3.45; z + 0.98 <= D / 2 - 0.1; z += 2.1) {
    const bx = -W / 2 + 0.75;
    l.prop("booth", bx, z, { w: 1.2, c: main, c2: trim });
    l.solid(bx, z, 1.2, 0.7);
    l.solid(bx, z - 0.95, 1.2, 0.2);
    l.solid(bx, z + 0.95, 1.2, 0.2);
    l.seatNpc(bx, z - 0.62, PI, 0.45, "bench", 0.2 + r.next() * 0.6, "patron");
    l.seatNpc(bx, z + 0.62, 0, 0.45, "bench", 0.3 + r.next() * 0.6, "hungry skier", "sit", "ski");
  }
  // --- window ledge with stools (south wall, west of the door)
  const lx0 = -W / 2 + 1.6,
    lx1 = doorX - 1.1;
  if (lx1 - lx0 > 1.2) {
    l.prop("ledge", (lx0 + lx1) / 2, D / 2 - 0.3, { w: lx1 - lx0, c: trim === "#f4f4f4" ? "#d8d0c0" : "#e8e0d0" });
    l.solid((lx0 + lx1) / 2, D / 2 - 0.3, lx1 - lx0, 0.45);
    const ns = Math.max(1, Math.floor((lx1 - lx0) / 0.8));
    for (let i = 0; i < ns; i++) {
      const sx = lx0 + 0.4 + i * ((lx1 - lx0 - 0.8) / Math.max(1, ns - 1));
      l.prop("stool", sx, D / 2 - 0.85, { c: main });
      l.seatNpc(sx, D / 2 - 0.85, PI, STOOL_Y, "stool", 0.25 + r.next() * 0.7, "patron");
    }
    windowsOn(l, lx0, lx1, D / 2 - 0.05, 0, Math.max(1, Math.round((lx1 - lx0) / 2)), 1.15);
  }
  // --- middle: small tables (kiosk: a shelf of motor oil and salmiakki instead of one)
  const tz = 0.7;
  let first = true;
  for (let x = -W / 2 + 3.0; x <= W / 2 - 2.8; x += 2.5) {
    if (kiosk && first) {
      l.prop("shelf", x, tz, { d: 2.2, s: "SALMIAKKI", n: hashStr(inp.id) });
      l.solid(x, tz, 0.9, 2.2);
      l.point("shelf", x + 0.8, tz, 1.1, "Browse: ice scrapers, motor oil, salmiakki");
    } else l.table(x, tz, 2, { round: false, chair: main, top: "#f0f0f0", candle: false, pBase: 0.2 });
    first = false;
  }
  // --- east wall: drinks fridge, the name in neon; the kiosk's slot machines by the door
  const fz = -D / 2 + 3.6;
  l.prop("fridges", W / 2 - 0.4, fz, { w: 2.0, yaw: FACE.east }); // glass doors face the room (west)
  l.solid(W / 2 - 0.4, fz, 0.8, 2.0);
  l.point("fridge", W / 2 - 1.3, fz, 1.0, "Grab a drink from the fridge");
  l.prop("neon", W / 2 - 0.07, fz, {
    y: 2.55,
    s: inp.name.toUpperCase().slice(0, 16),
    c: kiosk ? "#ff4f4f" : pizza ? "#ffb347" : "#ffd23a",
    w: 2.4,
    h: 0.5,
    yaw: FACE.east,
  });
  if (kiosk) {
    for (let i = 0; i < 2; i++) {
      const z = D / 2 - 2.6 + i * 0.75;
      l.prop("slotMachine", W / 2 - 0.35, z, { yaw: FACE.east });
      l.solid(W / 2 - 0.35, z, 0.6, 0.6);
    }
    l.point("slots", W / 2 - 1.1, D / 2 - 2.2, 1.0, "Play the slot machine");
    l.spot(W / 2 - 1.0, D / 2 - 2.6, H_PI, "stand", 0.35, "local", { outfit: "local" });
  }
  l.light(cmid, h - 0.3, cz + 0.6, kiosk ? "#f0fff4" : "#fff0d0", 5, 12);
  l.light(-1, h - 0.3, D / 2 - 2.0, kiosk ? "#f0fff4" : "#ffe0b0", 4, 12);
  l.light(gx, 1.6, -D / 2 + 0.9, "#ffb070", 2.5, 5);
  const greet = kiosk
    ? "Petrol-station grill: fluorescent lights, slot machines and a meat pie that has seen things."
    : pizza
      ? "The pizza oven roars. A man in ski boots is eating a whole pizza standing up."
      : "Grill smell, neon, a queue of hungry skiers. Somewhere a fryer sings.";
  return l.build(kiosk ? "cafe" : "restaurant", inp.id, inp.name, greet, seed, {
    hemi: { sky: "#f4fff8", ground: "#606660", i: 1.15 },
    background: "#0a0c10",
    spawn: { x: doorX, z: D / 2 - 2.1, yaw: 0 },
    music: kiosk ? "muzak" : "eurodance",
  });
}

// ------------------------------------------------------------------ HOTEL (lobby + your room)
export const HOTEL_ROOM_X = 40;
function hotel(inp: LayoutInput, r: Rand, seed: number, W: number, D: number): InteriorLayout {
  const l = new L(r);
  const h = 3.6;
  l.room("Lobby", -W / 2, -D / 2, W / 2, D / 2, h, "#6a4a32", r.pick(["#c9b08a", "#b89a74", "#d4bd98"]), "#7a5838", { logs: true });
  const doorX = 0;
  exitDoor(l, doorX, D, 1.8, "#4a3424");
  // reception desk
  const rz = -D / 2 + 2.0;
  l.prop("counter", 0, rz, { w: 4.2, d: 0.8, h: 1.1, c: "#4a2e1a", c2: "#c9a25a" });
  l.solid(0, rz, 4.2, 0.85);
  l.solid(-2.4, (rz - D / 2) / 2, 0.6, rz + D / 2);
  l.solid(2.4, (rz - D / 2) / 2, 0.6, rz + D / 2);
  l.prop("keyRack", 0, -D / 2 + 0.07, { y: 1.5, yaw: FACE.south });
  l.prop("sign", 0, -D / 2 + 0.07, { y: 2.75, w: 2.8, h: 0.5, s: "RECEPTION", c: "#f6e2b0", c2: "#3a2416", yaw: FACE.south });
  l.prop("bell", 0.9, rz - 0.1, { y: 1.1 });
  l.point("counter", 0, rz + 0.95, 1.5, "Talk to the receptionist");
  l.point("bell", 0.9, rz + 0.8, 0.6, "Ring the bell");
  l.spot(-0.4, -D / 2 + 1.1, PI, "staff", 0, "receptionist", { outfit: "staff" });
  // lounge with sofas around a rug + fireplace (east)
  const lx = W / 2 - 3.0,
    lz = 1.0;
  l.prop("rug", lx, lz, { w: 3.6, d: 3.0, c: "#7a2a22", c2: "#e8c27a", y: 0.005 });
  l.prop("fireplace", W / 2 - 0.45, lz, { yaw: FACE.east });
  l.solid(W / 2 - 0.45, lz, 0.9, 1.8);
  l.prop("antlers", W / 2 - 0.06, lz, { y: 2.7, yaw: FACE.east });
  l.prop("coffeeTable", lx - 0.2, lz, { w: 1.2, d: 0.7 });
  l.solid(lx - 0.2, lz, 1.2, 0.7);
  l.prop("sofa", lx - 1.6, lz, { yaw: -H_PI, w: 2.0, c: "#5a3a2a" });
  l.solid(lx - 1.75, lz, 0.6, 2.0);
  l.seatNpc(lx - 1.45, lz - 0.5, -H_PI, 0.45, "sofa", 0.4, "hotel guest");
  l.seatNpc(lx - 1.45, lz + 0.5, -H_PI, 0.45, "sofa", 0.7, "hotel guest");
  l.prop("armchair", lx, lz - 1.4, { yaw: PI, c: "#6b2f2a" });
  l.prop("fur", lx, lz - 1.4, { yaw: PI, y: 0.45 });
  l.seatNpc(lx, lz - 1.4, PI, 0.45, "armchair", 0.5, "hotel guest");
  l.light(W / 2 - 1.0, 0.9, lz, "#ff8a2a", 5, 9, "flicker");
  // lift doors on the west wall
  const liftZ = -0.5;
  l.prop("liftDoor", -W / 2 + 0.06, liftZ, { yaw: FACE.west });
  l.prop("sign", -W / 2 + 0.07, liftZ - 1.3, { y: 2.0, yaw: FACE.west, s: "LIFT ▲▼", c: "#ffffff", c2: "#30343a", w: 0.9, h: 0.3 });
  l.prop("liftDoor", -W / 2 + 0.06, liftZ + 2.0, { yaw: FACE.west, s: "broken" });
  l.prop("sign", -W / 2 + 0.07, liftZ + 2.0, { y: 1.3, yaw: FACE.west, s: "EPÄKUNNOSSA", c: "#ffdd55", c2: "#222", w: 1.0, h: 0.25 });
  const RX = HOTEL_ROOM_X;
  l.point("lift", -W / 2 + 0.8, liftZ, 1.0, inp.own ? "Take the lift up to your room" : "Take the lift up to a room", { x: RX, z: 1.3, yaw: 0 });
  // luggage, plants, a stuffed bear
  l.prop("luggageCart", -W / 2 + 1.4, D / 2 - 1.6, {});
  l.solid(-W / 2 + 1.4, D / 2 - 1.6, 1.0, 0.6);
  l.prop("plant", W / 2 - 0.6, D / 2 - 0.6, {});
  l.solid(W / 2 - 0.6, D / 2 - 0.6, 0.6, 0.6);
  l.prop("bear", -W / 2 + 0.8, -D / 2 + 0.8, { yaw: -PI * 0.75 });
  l.solid(-W / 2 + 0.8, -D / 2 + 0.8, 1.0, 1.0);
  l.spot(1.5, D / 2 - 2.2, 0, "phone", 0.3, "hotel guest", { outfit: "ski" });
  l.spot(0.6, -1.3, H_PI, "talk", 0.6, "hotel guest", { outfit: "street" }); // (venues) moved off the lobby bar
  l.spot(1.3, -1.0, -H_PI - 0.3, "talk", 0.6, "hotel guest", { outfit: "ski" });
  // --- (venues) lobby bar in the south-west: counter facing the windows, a free-standing back bar, stools
  {
    const x0 = -W / 2 + 2.4,
      x1 = -1.2,
      bz = 1.6,
      xm = (x0 + x1) / 2;
    l.prop("counter", xm, bz, { w: x1 - x0, d: 0.6, h: 1.1, c: "#4a2e1a", c2: "#c9a25a" });
    l.solid(xm, bz, x1 - x0, 0.65);
    l.solid(x0 - 0.15, 0.95, 0.3, 1.3);
    l.solid(x1 + 0.15, 0.95, 0.3, 1.3);
    l.prop("backbar", xm, 0.45, { w: x1 - x0 - 0.2, h: 2.2, c2: "#3a2416" });
    l.prop("backPanel", xm, 0.19, { w: x1 - x0 - 0.2, h: 2.25, yaw: PI }); // finished back towards the lifts
    l.solid(xm, 0.45, x1 - x0, 0.5);
    l.prop("sign", xm, 0.68, { y: 2.65, w: 1.6, h: 0.32, s: "LOBBY BAR", c: "#f6e2b0", c2: "#3a2416", yaw: FACE.south });
    // stools at both ends; the ordering spot in the middle stays clear (E there opens the menu, not a stool)
    for (const sx of [x0 + 0.35, x0 + 0.95, x1 - 0.95, x1 - 0.35]) {
      if (Math.abs(sx - xm) < 0.7) continue;
      l.prop("stool", sx, bz + 0.8, { c: "#6b2f2a" });
      l.seatNpc(sx, bz + 0.8, 0, STOOL_Y, "stool", sx < xm ? 2 : 0.3 + r.next() * 0.6, "hotel guest");
    }
    l.prop("pendant", xm - 0.6, bz, { y: h, c: "#ffd59a" });
    l.prop("pendant", xm + 0.6, bz, { y: h, c: "#ffd59a" });
    l.point("bar", xm, bz + 0.85, Math.max(1.4, (x1 - x0) / 2), "Order at the lobby bar");
    l.spot(xm, 1.0, PI, "staff", 0, "lobby bartender", { outfit: "staff" });
  }
  windowsOn(l, -W / 2 + 1.5, -1.5, D / 2 - 0.05, 0, 1, 0.9);
  windowsOn(l, 1.5, W / 2 - 1.5, D / 2 - 0.05, 0, 1, 0.9);
  l.prop("chandelier", 0, 0.8, { y: h });
  l.light(0, h - 0.8, 0.8, "#ffd59a", 5, 14);

  // ---- the room (separate area, reached by the lift)
  const rw = 5.6,
    rd = 5.0;
  l.room("Room", RX - rw / 2, -rd / 2, RX + rw / 2, rd / 2, 2.7, "#8a6a4a", "#e6dcc8", "#f4efe6");
  l.prop("liftDoor", RX, rd / 2 - 0.06, { yaw: 0, s: "room" });
  l.point("lift", RX, rd / 2 - 0.5, 0.7, "Back down to the lobby", { x: -W / 2 + 1.2, z: liftZ, yaw: -H_PI });
  // bed against the north wall
  l.prop("bed", RX - 0.9, -rd / 2 + 1.1, { w: 1.7, d: 2.1, c: "#f3f0ea", c2: "#7a2a2a" });
  l.solid(RX - 0.9, -rd / 2 + 1.1, 1.75, 2.15);
  l.seat(RX - 0.9, -rd / 2 + 1.1 + 0.8, PI, 0.55, "bed");
  l.point("bed", RX - 0.9, -rd / 2 + 2.4, 1.3, "Sleep until 09:00");
  l.prop("nightstand", RX - 2.15, -rd / 2 + 0.3, {});
  l.prop("lamp", RX - 2.15, -rd / 2 + 0.3, { y: 0.55 });
  // the window with a view (east wall)
  l.prop("window", RX + rw / 2 - 0.05, -0.6, { yaw: FACE.east, y: 0.8, w: 2.0, h: 1.5, s: "view" });
  l.point("window", RX + rw / 2 - 0.8, -0.6, 1.0, "Look out of the window");
  // minibar + boot dryer + wardrobe + desk
  l.prop("minibar", RX + rw / 2 - 0.35, rd / 2 - 1.6, { yaw: FACE.east });
  l.solid(RX + rw / 2 - 0.35, rd / 2 - 1.6, 0.6, 0.6);
  l.point("minibar", RX + rw / 2 - 1.0, rd / 2 - 1.6, 0.9, "Open the minibar (hotel prices)");
  l.prop("bootDryer", RX - rw / 2 + 0.3, rd / 2 - 0.9, { yaw: FACE.west });
  l.solid(RX - rw / 2 + 0.3, rd / 2 - 0.9, 0.5, 0.6);
  l.point("dryer", RX - rw / 2 + 0.9, rd / 2 - 0.9, 0.9, "Check the ski-boot dryer");
  l.prop("wardrobe", RX - rw / 2 + 0.35, 0.3, { yaw: FACE.west });
  l.solid(RX - rw / 2 + 0.35, 0.3, 0.7, 1.2);
  l.prop("desk", RX + rw / 2 - 0.4, 0.9 + 0.2, { yaw: FACE.east });
  l.solid(RX + rw / 2 - 0.4, 1.1, 0.7, 1.1);
  l.prop("tv", RX + rw / 2 - 0.07, 1.1, { y: 1.5, yaw: FACE.east, w: 0.9, h: 0.55 });
  l.prop("rug", RX + 0.6, 0.6, { w: 2.0, d: 1.4, c: "#c9b28a", c2: "#8a2a2a", y: 0.005 });
  l.light(RX - 2.0, 1.4, -rd / 2 + 0.5, "#ffcf8a", 3.5, 8);
  return l.build(
    "hotel",
    inp.id,
    inp.name,
    inp.own ? "Your hotel. The receptionist recognises you, sadly." : "A hotel lobby. Warm, quiet, smells of pine and expensive coffee.",
    seed,
    {
      hemi: { sky: "#ffe2b8", ground: "#3a2818", i: 0.9 },
      background: "#100a06",
      spawn: { x: doorX, z: D / 2 - 2.1, yaw: 0 },
      music: "lounge",
    },
  );
}

// ------------------------------------------------------------------ SAUNA (+ avanto)
function sauna(inp: LayoutInput, r: Rand, seed: number): InteriorLayout {
  const l = new L(r);
  // changing room
  const W = 7,
    D = 5;
  l.room("Changing room", -W / 2, -D / 2, W / 2, D / 2, 2.8, "#a8b4b4", "#c8a070", "#d8b888", { logs: true });
  exitDoor(l, 1.8, D, 1.2, "#6a4a2a");
  l.prop("lockers", W / 2 - 0.25, 0, { yaw: FACE.east, n: 6 });
  l.solid(W / 2 - 0.25, 0, 0.5, 3.0);
  l.prop("bench", 0.6, 0.4, { w: 2.2, d: 0.45, yaw: 0 });
  l.solid(0.6, 0.4, 2.2, 0.45);
  l.seatNpc(0.2, 0.4, PI, 0.45, "bench", 0.4, "sauna-goer", "sit", "towel");
  l.seat(1.1, 0.4, PI, 0.45, "bench");
  l.prop("towels", -W / 2 + 0.07, D / 2 - 1.0, { y: 1.6, yaw: FACE.west, n: 4 });
  l.point("towel", -W / 2 + 0.7, D / 2 - 1.0, 0.8, "Grab a towel");
  l.prop("cooler", W / 2 - 0.4, D / 2 - 0.5, { yaw: FACE.east });
  l.solid(W / 2 - 0.4, D / 2 - 0.5, 0.6, 0.6);
  l.point("fridge", W / 2 - 1.0, D / 2 - 0.6, 0.9, "Sauna beer cooler (honesty box)");
  l.prop("sign", 0, D / 2 - 0.06, { y: 2.3, yaw: 0, s: "SAUNA RULES: 1. SAUNA", c: "#2a1a0a", c2: "#f0d8a8", w: 2.2, h: 0.3 });
  l.light(0, 2.4, 0, "#ffe0b0", 4, 10);

  // sauna room (north)
  const sx0 = -W / 2,
    sx1 = 1.0,
    sz0 = -D / 2 - 4.2,
    sz1 = -D / 2;
  l.room("Sauna", sx0, sz0, sx1, sz1, 2.4, "#6a4a30", "#c08850", "#a87040", { logs: true });
  l.door(-0.4, sz1, "x", 0.8, "#b07a40");
  l.openings[l.openings.length - 1].swing = 1; // (saunaseat) closed sauna door, opens out into the changing room
  l.prop("sign", -0.4, sz1 + 0.06, { y: 2.3, yaw: PI, s: "SAUNA  ♨ 90 °C", c: "#ffe3b0", c2: "#5a2a10", w: 1.3, h: 0.3 });
  // tiered benches (lauteet) along the north wall
  l.prop("lauteet", (sx0 + sx1) / 2, sz0 + 1.0, { w: sx1 - sx0, d: 2.0 });
  l.solid((sx0 + sx1) / 2, sz0 + 0.85, sx1 - sx0, 1.7);
  for (let i = 0; i < 3; i++) {
    const x = sx0 + 0.8 + i * 1.3;
    l.seatNpc(x, sz0 + 0.55, PI, 0.95, "bench", 0.2 + i * 0.25, "sauna-goer", "sauna", "towel");
    l.seatNpc(x + 0.5, sz0 + 1.45, PI, 0.45, "bench", 0.5 + i * 0.15, "sauna-goer", "sauna", "towel");
  }
  // kiuas in the south-west corner of the sauna
  const kx = sx0 + 0.6,
    kz = sz1 - 0.7;
  l.prop("kiuas", kx, kz, {});
  l.solid(kx, kz, 0.8, 0.8);
  l.prop("bucket", kx + 0.75, kz + 0.1, {});
  l.point("kiuas", kx + 0.9, kz - 0.2, 1.2, "Throw löyly on the kiuas");
  l.light(kx + 0.2, 0.7, kz - 0.2, "#ff7a2a", 4, 6, "flicker");

  // door from the changing room out to the avanto area (west)
  l.door(-W / 2, 1.2, "z", 1.0, "#6a4a2a");
  l.prop("sign", -W / 2 + 0.06, 1.2 - 0.9, { y: 2.0, yaw: FACE.west, s: "AVANTO →", c: "#cfefff", c2: "#1a3a5a", w: 0.9, h: 0.3 });
  const ox0 = -W / 2 - 11,
    ox1 = -W / 2,
    oz0 = -4.5,
    oz1 = 5.5;
  l.room("Avanto", ox0, oz0, ox1, oz1, 30, "#e8f0f6", "#fff", "#fff", { outdoor: true });
  l.prop("deck", -W / 2 - 1.5, 1.2, { w: 3.0, d: 2.2 });
  const hx = ox0 + 4.0,
    hz = 0.5;
  l.prop("iceHole", hx, hz, { w: 2.2, d: 1.6 });
  l.solid(hx, hz, 1.9, 1.3);
  l.point("avanto", hx + 1.5, hz, 1.4, "Dip into the avanto (ice hole)");
  l.prop("fence", (ox0 + ox1) / 2, 0, { w: ox1 - ox0, d: oz1 - oz0 });
  l.prop("lantern", hx + 1.3, hz - 1.0, {});
  l.prop("lantern", -W / 2 - 3.0, -0.4, {});
  for (let i = 0; i < 7; i++) l.prop("birch", ox0 - 0.8 - r.range(0, 4), oz0 + r.range(0, oz1 - oz0), { h: r.range(5, 9) });
  // (north row: kept clear of the sauna room behind the east end, or a spruce pokes through its west wall)
  for (let i = 0; i < 6; i++) l.prop("spruce", ox0 + r.range(0, ox1 - ox0 - 3), oz0 - 1 - r.range(0, 3), { h: r.range(5, 11) });
  for (let i = 0; i < 4; i++) l.prop("spruce", ox0 + r.range(0, ox1 - ox0 - 2), oz1 + 1 + r.range(0, 3), { h: r.range(5, 10) });
  l.prop("stars", (ox0 + ox1) / 2, 0, {});
  l.spot(hx + 0.6, hz - 1.3, PI * 0.2, "steam", 0.2, "steaming Finn", { outfit: "towel" });
  l.spot(hx - 0.5, hz + 1.3, PI * 0.9, "steam", 0.6, "steaming Finn", { outfit: "towel" });
  l.light(hx + 1.3, 1.6, hz - 0.6, "#ffb860", 4, 12, "flicker");
  return l.build(
    "sauna",
    inp.id,
    inp.name,
    "Changing room. Hot wooden sauna to the north, a hole in the ice to the west. Towel optional (it's Finland).",
    seed,
    {
      // (cool night sky light: a warm hemi turned the avanto's snow into sand; the rooms get their warmth from their lamps and the kiuas)
      hemi: { sky: "#c4d0e6", ground: "#3a3630", i: 0.8 },
      background: "#0a1428",
      spawn: { x: 1.8, z: D / 2 - 1.2, yaw: 0 },
      music: "sauna",
    },
  );
}

// ------------------------------------------------------------------ RENTAL
function rental(inp: LayoutInput, r: Rand, seed: number, W: number, D: number): InteriorLayout {
  const l = new L(r);
  const h = 3.4;
  l.room("Rental", -W / 2, -D / 2, W / 2, D / 2, h, "#3a3f46", "#e2e2dc", "#f0f0f0");
  const doorX = W / 2 - 2.2;
  exitDoor(l, doorX, D, 1.6, "#2a5a8a");
  // counter (north)
  const cz = -D / 2 + 2.0;
  l.prop("counter", 0.8, cz, { w: 4.6, d: 0.7, h: 1.05, c: "#2a5a8a", c2: "#f0f0f0" });
  l.solid(0.8, cz, 4.6, 0.75);
  l.solid(-1.75, (cz - D / 2) / 2, 0.5, cz + D / 2);
  l.solid(3.35, (cz - D / 2) / 2, 0.5, cz + D / 2);
  l.prop("register", 2.2, cz, { y: 1.05 });
  l.prop("sign", 0.8, -D / 2 + 0.07, { y: 2.6, w: 3.6, h: 0.6, s: "RENT · SKI · REGRET", c: "#ffffff", c2: "#2a5a8a", yaw: FACE.south });
  l.prop("helmetShelf", 0.8, -D / 2 + 0.25, { w: 4, yaw: FACE.south });
  l.point("counter", 0.8, cz + 0.9, 1.7, "Rent skis / buy a lift pass");
  l.spot(0.6, -D / 2 + 1.1, PI, "staff", 0, "rental clerk", { outfit: "staff" });
  // ski racks along the west wall + snowboards on the east wall
  l.prop("skiRack", -W / 2 + 0.35, 0.5, { yaw: FACE.west, w: D - 3, n: 18 });
  l.solid(-W / 2 + 0.35, 0.5, 0.7, D - 3);
  l.point("rack", -W / 2 + 1.2, 0.5, 1.4, "Browse the skis");
  l.prop("boardRack", W / 2 - 0.3, -0.6, { yaw: FACE.east, w: 3, n: 8 });
  l.solid(W / 2 - 0.3, -0.6, 0.6, 3);
  // boot wall in the north-west corner
  l.prop("bootWall", -W / 2 + 1.9, -D / 2 + 0.25, { w: 2.4, yaw: FACE.south });
  l.point("boots", -W / 2 + 1.9, -D / 2 + 1.0, 1.0, "Look at the boot wall");
  // benches for trying boots on
  l.prop("bench", 0, D / 2 - 2.6, { w: 2.4, d: 0.45 });
  l.solid(0, D / 2 - 2.6, 2.4, 0.45);
  l.seatNpc(-0.6, D / 2 - 2.6, 0, 0.45, "bench", 0.3, "skier", "sit");
  l.seatNpc(0.6, D / 2 - 2.6, 0, 0.45, "bench", 0.7, "skier", "sit");
  l.spot(-W / 2 + 1.4, 1.3, H_PI, "talk", 0.4, "skier", { outfit: "ski" });
  l.spot(2.4, 1.2, 0.3, "phone", 0.5, "skier", { outfit: "ski" });
  l.prop("poster", W / 2 - 0.06, D / 2 - 1.8, { y: 1.6, yaw: FACE.east, s: "LEVI" });
  // (guns) the hunting & fishing corner: guns and ammo are sold at the counter (src/player/guns.ts)
  l.prop("sign", W / 2 - 0.07, -0.6, { y: 2.75, w: 2.6, h: 0.42, s: "ERÄ-PÖLLÖ · HUNTING & FISHING", c: "#f2e6c8", c2: "#3d4a2a", yaw: FACE.west });
  l.light(-1.5, h - 0.2, 0, "#f4f8ff", 5, 12);
  l.light(2.5, h - 0.2, 0.5, "#f4f8ff", 4, 12);
  l.prop("tubeLights", 0, 0, { y: h - 0.05, w: W - 2, d: D - 2, n: 3 });
  return l.build("rental", inp.id, inp.name, "Rows of skis. A bored teenager asks your boot size without looking up.", seed, {
    hemi: { sky: "#e8f0ff", ground: "#40444a", i: 1.1 },
    background: "#0a0c10",
    spawn: { x: doorX, z: D / 2 - 2.1, yaw: 0 },
    music: "muzak",
  });
}

// ------------------------------------------------------------------ SHOP
function shop(inp: LayoutInput, r: Rand, seed: number, W: number, D: number): InteriorLayout {
  const l = new L(r);
  const h = 3.6;
  l.room("Shop", -W / 2, -D / 2, W / 2, D / 2, h, "#c8cac4", "#eceee8", "#f6f6f2");
  const doorX = W / 2 - 2.0;
  exitDoor(l, doorX, D, 1.8, "#9ab8c8");
  // checkout by the door
  const ckx = doorX - 2.8;
  l.prop("checkout", ckx, D / 2 - 2.2, { yaw: FACE.east });
  l.solid(ckx, D / 2 - 2.2, 0.8, 2.0);
  l.point("counter", ckx + 0.9, D / 2 - 2.2, 1.2, "Pay at the checkout");
  l.spot(ckx - 0.7, D / 2 - 2.0, -H_PI, "staff", 0, "cashier", { outfit: "staff" });
  l.spot(ckx + 0.8, D / 2 - 3.2, 0, "phone", 0.3, "shopper", { outfit: "street" });
  // (venues) bottle-return machine by the door (returns are paid at the till) + the hunting-shelf notice over the checkout
  l.prop("pantti", W / 2 - 0.45, D / 2 - 0.8, { yaw: FACE.east });
  l.solid(W / 2 - 0.45, D / 2 - 0.8, 0.6, 0.9);
  l.prop("sign", W / 2 - 0.07, D / 2 - 0.8, { y: 2.3, yaw: FACE.east, s: "PANTTI", c: "#ffffff", c2: "#2a6fdb", w: 0.9, h: 0.3 });
  l.prop("sign", ckx - 0.2, D / 2 - 0.07, { y: 2.4, yaw: 0, s: "ERÄ · HUNTING: ASK AT THE TILL", c: "#f2e6c8", c2: "#3d4a2a", w: 2.6, h: 0.36 });
  // aisles
  const labels = ["SALMIAKKI", "SNACKS", "SAUSAGE", "RYE BREAD"];
  const ax = [-W / 2 + 2.4, -W / 2 + 5.0, -W / 2 + 7.6, -W / 2 + 10.2].filter((x) => x < W / 2 - 3.0);
  const az0 = -D / 2 + 2.6,
    az1 = D / 2 - 3.8;
  ax.forEach((x, i) => {
    l.prop("shelf", x, (az0 + az1) / 2, { d: az1 - az0, s: labels[i], n: hashStr(labels[i]) });
    l.solid(x, (az0 + az1) / 2, 0.9, az1 - az0);
    l.prop("sign", x, az1 + 0.02, {
      y: 2.3,
      yaw: PI,
      s: labels[i],
      c: labels[i] === "SALMIAKKI" ? "#ffffff" : "#203040",
      c2: labels[i] === "SALMIAKKI" ? "#111111" : "#ffd23a",
      w: 1.6,
      h: 0.35,
    });
    if (labels[i] === "SALMIAKKI") {
      l.point("salmiakki", x + 0.8, (az0 + az1) / 2, 1.5, "Try the salmiakki");
      l.point("salmiakki", x - 0.8, (az0 + az1) / 2, 1.5, "Try the salmiakki");
    } else l.point("shelf", x + 0.8, (az0 + az1) / 2, 1.2, `Browse: ${labels[i].toLowerCase()}`);
    l.spot(x + 0.8, az0 + r.range(0.5, az1 - az0 - 0.5), r.chance(0.5) ? H_PI : -H_PI, "phone", 0.2 + i * 0.2, "shopper", {
      outfit: r.chance(0.5) ? "street" : "local",
    });
  });
  // fridges along the north wall
  l.prop("fridges", 0, -D / 2 + 0.4, { w: W - 2, yaw: FACE.south });
  l.solid(0, -D / 2 + 0.4, W - 2, 0.8);
  l.point("fridge", 0, -D / 2 + 1.3, W / 2 - 1, "Grab something from the fridge");
  l.prop("sign", 0, -D / 2 + 0.06, { y: 2.6, yaw: FACE.south, s: "LONKERO 5,5 % · KYLMÄ", c: "#ffffff", c2: "#d12a2a", w: 3.0, h: 0.4 });
  l.prop("cart", 2.0, D / 2 - 1.0, {});
  l.prop("tubeLights", 0, 0, { y: h - 0.05, w: W - 2, d: D - 2, n: 4 });
  l.light(-2, h - 0.2, 0, "#f0fff4", 6, 14);
  l.light(3, h - 0.2, 0, "#f0fff4", 6, 14);
  return l.build("shop", inp.id, inp.name, "Fluorescent lights, overpriced hand warmers and a whole aisle of salmiakki.", seed, {
    hemi: { sky: "#f4fff8", ground: "#606660", i: 1.25 },
    background: "#0a0c10",
    spawn: { x: doorX, z: D / 2 - 2.1, yaw: 0 },
    music: "muzak",
  });
}

// ------------------------------------------------------------------ CABIN (friend's mökki party)
function cabin(inp: LayoutInput, r: Rand, seed: number): InteriorLayout {
  const l = new L(r);
  const W = 9,
    D = 7,
    h = 2.8;
  l.room("Mökki", -W / 2, -D / 2, W / 2, D / 2, h, "#7a5432", "#a06a3a", "#7a4e2a", { logs: true });
  exitDoor(l, -W / 2 + 1.5, D, 1.0, "#5a3a20");
  // fireplace corner
  l.prop("fireplace", -W / 2 + 0.45, -D / 2 + 1.6, { yaw: FACE.west });
  l.solid(-W / 2 + 0.45, -D / 2 + 1.6, 0.9, 1.8);
  l.light(-W / 2 + 1.0, 0.9, -D / 2 + 1.6, "#ff8a2a", 7, 10, "flicker");
  // sofa + party table
  l.prop("sofa", 0.8, -D / 2 + 0.5, { yaw: PI, w: 2.6, c: "#4a5a3a" });
  l.solid(0.8, -D / 2 + 0.5, 2.6, 0.8);
  for (let i = 0; i < 3; i++) l.seatNpc(-0.1 + i * 0.9, -D / 2 + 0.75, PI, 0.45, "sofa", i * 0.15, "friend");
  l.prop("partyTable", 0.8, -D / 2 + 2.0, { w: 1.8, d: 0.8 });
  l.solid(0.8, -D / 2 + 2.0, 1.8, 0.8);
  l.point("party", 0.8, -D / 2 + 2.9, 1.3, "Grab a drink from the party table");
  // stereo
  l.prop("stereo", W / 2 - 0.35, -D / 2 + 1.2, { yaw: FACE.east });
  l.solid(W / 2 - 0.35, -D / 2 + 1.2, 0.5, 0.9);
  l.point("jukebox", W / 2 - 1.0, -D / 2 + 1.2, 1.0, "Change the playlist");
  // friends
  for (let i = 0; i < 5; i++)
    l.spot(r.range(-1.8, 2.8), r.range(0, D / 2 - 1.2), r.range(-PI, PI), "dance", 0.1 * i, "friend", { outfit: r.chance(0.5) ? "local" : "street" });
  l.spot(W / 2 - 1.2, D / 2 - 1.2, PI * 0.8, "drink", 0, "friend", { outfit: "local" });
  l.spot(W / 2 - 1.8, D / 2 - 0.9, -PI * 0.6, "talk", 0, "friend", { outfit: "street" });
  l.spot(-W / 2 + 2.0, 0.3, -H_PI, "talk", 0, "friend", { outfit: "local" });
  // small sauna door (decor), kitchen corner, antlers, rag rugs
  l.prop("liftDoor", W / 2 - 0.06, D / 2 - 2.6, { yaw: FACE.east, s: "sauna" });
  l.prop("sign", W / 2 - 0.07, D / 2 - 2.6, { y: 2.3, yaw: FACE.east, s: "SAUNA (LÄMPIÄÄ)", c: "#ffe3b0", c2: "#5a2a10", w: 1.2, h: 0.25 });
  l.point("kiuas", W / 2 - 0.7, D / 2 - 2.6, 0.9, "Mökki sauna (it's heating up)");
  l.prop("rug", 0.5, 0.6, { w: 3.0, d: 2.0, c: "#c83a3a", c2: "#3a6ac8", y: 0.005 });
  l.prop("antlers", 0.8, -D / 2 + 0.06, { y: 2.2, yaw: FACE.south });
  l.prop("stringLights", 0, 0, { y: h - 0.2, w: W - 0.8, d: D - 0.8, n: 3, c: "#ff9ad8" });
  windowsOn(l, -1, W / 2 - 1, D / 2 - 0.05, 0, 2, 1.0);
  l.prop("sign", 0.8, -D / 2 + 0.06, { y: 1.6, yaw: FACE.south, s: "ONNEA TEEMU 30 V!", c: "#ff3fa4", c2: "#fff4c0", w: 2.0, h: 0.35 });
  l.light(0.5, h - 0.4, 0.5, "#ffc28a", 4, 10);
  l.light(2.5, h - 0.4, -1.0, "#ff6fb8", 2.5, 8, "disco");
  return l.build("cabin", inp.id, inp.name, "Your friend's mökki! \"YOU CAME! Shoes off. Sauna's heating. Beer's in the snowbank.\"", seed, {
    hemi: { sky: "#ffcf9a", ground: "#3a2416", i: 0.8 },
    background: "#100804",
    spawn: { x: -W / 2 + 1.5, z: D / 2 - 1.2, yaw: 0 },
    music: "humppa",
  });
}

// ------------------------------------------------------------------ collision (used by the sim)
export interface Collider {
  walk: Rect[];
  exitZones: Rect[];
  collide(pos: { x: number; z: number }, r: number): boolean;
  floorAt(x: number, z: number): number;
  /** Is (x,z) inside the walkable area (ignoring furniture), with a margin? Used by the camera. */
  open(x: number, z: number, margin: number): boolean;
  /** Ceiling height above (x,z) (Infinity outdoors). */
  ceilingAt(x: number, z: number): number;
}

export function makeCollider(lay: InteriorLayout): Collider {
  const R = 0.3;
  const walk: Rect[] = [];
  /** walkable minus the street-door passages (the camera must stay inside) */
  const camWalk: Rect[] = [];
  const exitZones: Rect[] = [];
  for (const rm of lay.rooms) if (!rm.closed) walk.push({ x0: rm.x0 + R, z0: rm.z0 + R, x1: rm.x1 - R, z1: rm.z1 - R });
  camWalk.push(...walk);
  for (const o of lay.openings) {
    if (!o.walk) continue;
    const hw = o.w / 2 - R;
    const out = o.exit ? 1.2 : 0.7;
    const rr: Rect =
      o.axis === "x" ? { x0: o.x - hw, x1: o.x + hw, z0: o.z - 0.7, z1: o.z + out } : { x0: o.x - 0.7, x1: o.x + 0.7, z0: o.z - hw, z1: o.z + hw };
    walk.push(rr);
    if (!o.exit) camWalk.push(rr);
    if (o.exit) exitZones.push({ x0: o.x - o.w / 2, x1: o.x + o.w / 2, z0: o.z + 0.25, z1: o.z + 2 });
  }
  const solids = lay.solids;
  const plats = lay.platforms;
  return {
    walk,
    exitZones,
    collide(pos, r) {
      let hit = false;
      // furniture: push circle out of boxes
      for (const b of solids) {
        const cx = Math.max(b.x0, Math.min(pos.x, b.x1));
        const cz = Math.max(b.z0, Math.min(pos.z, b.z1));
        const dx = pos.x - cx;
        const dz = pos.z - cz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        hit = true;
        if (d2 > 1e-10) {
          const d = Math.sqrt(d2);
          pos.x = cx + (dx / d) * r;
          pos.z = cz + (dz / d) * r;
        } else {
          // centre inside the box: leave by the nearest side
          const l = pos.x - b.x0,
            rr = b.x1 - pos.x,
            t = pos.z - b.z0,
            bt = b.z1 - pos.z;
          const m = Math.min(l, rr, t, bt);
          if (m === l) pos.x = b.x0 - r;
          else if (m === rr) pos.x = b.x1 + r;
          else if (m === t) pos.z = b.z0 - r;
          else pos.z = b.z1 + r;
        }
      }
      // walls: stay inside the union of walkable rects
      let best = Infinity,
        bx = pos.x,
        bz = pos.z;
      for (const w of walk) {
        const cx = Math.max(w.x0, Math.min(pos.x, w.x1));
        const cz = Math.max(w.z0, Math.min(pos.z, w.z1));
        const d = (cx - pos.x) ** 2 + (cz - pos.z) ** 2;
        if (d < best) {
          best = d;
          bx = cx;
          bz = cz;
          if (d === 0) break;
        }
      }
      if (best > 0) {
        pos.x = bx;
        pos.z = bz;
        hit = true;
      }
      return hit;
    },
    floorAt(x, z) {
      let y = 0;
      for (const p of plats) if (x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1) y = Math.max(y, p.h);
      return y;
    },
    open(x, z, m) {
      for (const w of camWalk) if (x >= w.x0 - R + m && x <= w.x1 + R - m && z >= w.z0 - R + m && z <= w.z1 + R - m) return true;
      return false;
    },
    ceilingAt(x, z) {
      for (const rm of lay.rooms) if (x >= rm.x0 && x <= rm.x1 && z >= rm.z0 && z <= rm.z1) return rm.outdoor ? Infinity : rm.h;
      return 3;
    },
  };
}
