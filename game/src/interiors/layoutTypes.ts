import type { VenueStyle } from "../sim/venueStyle";
import type { InteractionSpot } from "../world/spots";
import type { ClubConcept } from "../sim/clubs";
import type { RoomPaint } from "./roomPaint";

export type InteriorKind = "bar" | "club" | "restaurant" | "cafe" | "hotel" | "shop" | "rental" | "sauna" | "cabin";

export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** What a room is made of. The colours next to it are only paint, so an art style can change them and get the same room. */
export interface RoomBuild {
  floor: "boards" | "paintedBoards" | "carpet" | "tiles" | "slabs" | "smooth" | "snow";
  wall: "logs" | "panels" | "plaster" | "none";
  ceil: "panels" | "plaster" | "none";
}

export interface Room extends Rect {
  name: string;
  h: number;
  floor: string;
  wall: string;
  ceil: string;
  built: RoomBuild;
  /** Set when the venue chose its own paint; the three colours above are then that paint. */
  paint?: RoomPaint;
  outdoor?: boolean;
  closed?: boolean;
}

export interface Opening {
  x: number;
  z: number;
  axis: "x" | "z";
  w: number;
  y0: number;
  y1: number;
  walk: boolean;
  exit?: boolean;
  color?: string;
  swing?: 1 | -1;
}

export interface Platform extends Rect {
  h: number;
}

export interface Seat {
  x: number;
  z: number;
  yaw: number;
  y: number;
  type: "stool" | "chair" | "sofa" | "bench" | "bed" | "armchair";
  /** Height of what the feet rest on, when that is not the floor of the room. */
  feet?: number;
  /** Which way of sitting in the heat this place on a sauna bench has. */
  lauteet?: number;
  /** Below 1, E prefers this place to nearer ones: an upper bench stands behind the lower one. */
  pull?: number;
  /** Metres from the seat to a low table in front of it, when the feet of tall people would reach into it. */
  legroom?: number;
  /** Metres in front of the middle of the seat they sit, when the back behind them needs it. */
  ahead?: number;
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
  | "coat"
  | "slots"
  | "quiz"
  | "songbook"
  | "tank"
  | "danceoff"
  | "photo"
  | "roundbell"
  | "luge"
  | "bassbin"
  | "bottle"
  | "screen"
  | "whiteboard"
  | "flipchart"
  | "speakerphone"
  | "pulla"
  | "knots";

export interface Point {
  kind: PointKind;
  x: number;
  z: number;
  r: number;
  label: string;
  to?: { x: number; z: number; yaw: number };
  leaves?: boolean;
  /** Until it has been used, the point reaches `r` metres from this whole line and goes before seats and guests; with `once` it is then gone until the next visit. */
  along?: { x0: number; x1: number; r: number; once?: boolean };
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
  p: number;
  seat?: number;
  y?: number;
  role: string;
  outfit?: "ski" | "street" | "local" | "staff" | "dark" | "towel" | "haalari" | "black" | "glam" | "retro";
  dance?: number;
  /** for a DJ: metres ahead to the middle of the records, and up to them */
  deck?: { ahead: number; up: number };
  soup?: true;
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

export const ROOM_LIGHTS = 4;
export interface LightDef {
  x: number;
  y: number;
  z: number;
  color: string;
  i: number;
  dist: number;
  fx?: "flicker" | "disco" | "pulse" | "strobe" | "sweep";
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
  music: string;
  style?: VenueStyle;
  concept?: ClubConcept;
}

export interface LayoutInput {
  id: string;
  kind: InteriorKind;
  name: string;
  area: number;
  own?: boolean;
  style?: VenueStyle;
}
