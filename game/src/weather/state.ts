import type { WxEvent, WxKind, WxPhase } from "./events";
import { seasonAt, type Season } from "../season/calendar";

export interface WxLive {
  kind: WxKind | "powder" | null;
  phase: WxPhase | null;
  k: number;
  ev: WxEvent | null;
  now: number;
  /** in the village */
  tempC: number;
  /** where the player stands: hollows are colder on a still night, heights milder */
  hereC: number;
  hereOffset: number;
  still: number;
  windMs: number;
  windX: number;
  windZ: number;
  upperClosed: boolean;
  closingIn: number | null;
  powder: number;
  slush: number;
  ice: number;
  daylight: number;
  dayLen: number;
  sunNoon: number;
  sunHalf: number;
  sunElev: number;
  skiMu: number;
  traffic: number;
  barFill: number;
  wildlife: number;
  carSnow: number;
  carFrost: number;
  windGain: number;
  squeak: boolean;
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
  hereC: -12,
  hereOffset: 0,
  still: 0,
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
  sunNoon: 12,
  sunHalf: 0,
  sunElev: -0.03,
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

export const wxPowderU = { value: 0 };
export const wxBareU = { value: 0 };
