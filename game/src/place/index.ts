/**
 * The place the game is set in, read from places/<id>/place.json (the same file the world-data tools read).
 * Pure data: no DOM, so the Worker bundles it too. The build picks the place; today only Levi exists.
 */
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
}

export const place: Place = { ...levi, playSize: levi.area.playSize };
