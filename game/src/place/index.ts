import { LAT_DEG, LON_DEG, ZONE_MERIDIAN_DEG } from "../season/solar.ts";
import levi from "../../../places/levi/place.json" with { type: "json" };

export interface Place {
  id: string;
  title: string;
  shortName: string;
  defaultRoom: string;
  world: string;
  timeZone: string;
  core: { x: number; z: number };
  playSize: number;
  latitude: number;
  longitude: number;
  zoneMeridian: number;
  snow: boolean;
  /** the roofs with snow to clear, in the order of `anchors/roofs.json`: middle and reach in metres */
  roofs?: number[][];
}

declare const __PLACE__:
  | (Omit<Place, "playSize" | "latitude" | "longitude" | "zoneMeridian" | "snow"> & {
      area: { playSize: number };
      climate?: { latitude: number; longitude?: number; zoneMeridian?: number; snow?: boolean };
    })
  | undefined;

const chosen = typeof __PLACE__ === "undefined" ? levi : __PLACE__;
export const place: Place = {
  ...chosen,
  playSize: chosen.area.playSize,
  latitude: chosen.climate?.latitude ?? LAT_DEG,
  longitude: chosen.climate?.longitude ?? LON_DEG,
  zoneMeridian: chosen.climate?.zoneMeridian ?? ZONE_MERIDIAN_DEG,
  snow: chosen.climate?.snow ?? true,
};
