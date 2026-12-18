import { LAT_DEG } from "../season/solar.ts";
import levi from "../../../places/levi/place.json" with { type: "json" };

export interface Place {
  id: string;
  title: string;
  defaultRoom: string;
  timeZone: string;
  playSize: number;
  latitude: number;
}

declare const __PLACE__: (Omit<Place, "playSize" | "latitude"> & { area: { playSize: number }; climate?: { latitude: number } }) | undefined;

const chosen = typeof __PLACE__ === "undefined" ? levi : __PLACE__;
export const place: Place = { ...chosen, playSize: chosen.area.playSize, latitude: chosen.climate?.latitude ?? LAT_DEG };
