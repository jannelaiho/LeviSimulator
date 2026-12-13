/**
 * The place the game is set in, read from places/<id>/place.json (the same file the world-data tools read).
 * Pure data: no DOM, so the Worker bundles it too. A build for another place (PLACE=<id>, see vite.config.ts) defines
 * __PLACE__; without it the bundle holds Levi.
 */
import { LAT_DEG } from "../season/solar.ts";
import levi from "../../../places/levi/place.json" with { type: "json" };

export interface Place {
  id: string;
  /** the game's title, shown in the browser tab */
  title: string;
  /** the room a player joins when none is named */
  defaultRoom: string;
  /** IANA time zone of the place: daily challenges, scoreboard periods and the season calendar cut on it */
  timeZone: string;
  /** side of the square play area in metres */
  playSize: number;
  /** degrees north: the sky's sun path follows it */
  latitude: number;
}

declare const __PLACE__: (Omit<Place, "playSize" | "latitude"> & { area: { playSize: number }; climate?: { latitude: number } }) | undefined;

const chosen = typeof __PLACE__ === "undefined" ? levi : __PLACE__;
export const place: Place = { ...chosen, playSize: chosen.area.playSize, latitude: chosen.climate?.latitude ?? LAT_DEG };
