/**
 * (wx) Live weather-event state: a leaf module (type-only imports) so the sim (ski friction, cars) can read the
 * multipliers without pulling in the renderer. Written every frame by weather/runtime.ts (wxFrame).
 */
import type { WxEvent, WxKind, WxPhase } from "./events";
import { seasonAt, type Season } from "../season/calendar";

export interface WxLive {
  /** live event kind ("powder" = the morning after a blizzard) */
  kind: WxKind | "powder" | null;
  phase: WxPhase | null;
  /** intensity 0..1 (eased in / out) */
  k: number;
  ev: WxEvent | null;
  /** world game minutes now */
  now: number;
  tempC: number;
  windMs: number;
  /** wind direction (unit vector, x / z) */
  windX: number;
  windZ: number;
  /** blizzard: upper lifts closed now */
  upperClosed: boolean;
  /** blizzard warning: game minutes until the upper lifts close (null otherwise) */
  closingIn: number | null;
  /** deep snow on pistes 0..1 (blizzard + the powder morning) */
  powder: number;
  /** spring: wet afternoon slush 0..1 / icy morning 0..1 */
  slush: number;
  ice: number;
  /** extra daylight 0..1 (bluebird sun, spring days): how strong the sun is */
  daylight: number;
  /** length of the sunny day 0 (kaamos: a low sun around noon only) .. 1 (May: sun from early morning to evening) */
  dayLen: number;
  /** multipliers */
  skiMu: number;
  traffic: number;
  barFill: number;
  wildlife: number;
  carSnow: number;
  carFrost: number;
  windGain: number;
  squeak: boolean;
  /** phone battery 0..100 (drains outdoors in a cold snap, recharges indoors) */
  battery: number;
  today: string;
  tomorrow: string;
  season: Season;
}

export const wx: WxLive = {
  kind: null,
  phase: null,
  k: 0,
  ev: null,
  now: 0,
  tempC: -12,
  windMs: 2,
  windX: 0.8,
  windZ: 0.6,
  upperClosed: false,
  closingIn: null,
  powder: 0,
  slush: 0,
  ice: 0,
  daylight: 0,
  dayLen: 0,
  skiMu: 1,
  traffic: 1,
  barFill: 1,
  wildlife: 1,
  carSnow: 1,
  carFrost: 1,
  windGain: 1,
  squeak: false,
  battery: 78,
  today: "",
  tomorrow: "",
  season: seasonAt(Date.now()),
};

/** (wx) terrain shader uniform: fresh snow on the pistes (world/terrain.ts), = wx.powder */
export const wxPowderU = { value: 0 };
