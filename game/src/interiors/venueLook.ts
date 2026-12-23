import { VENUE_LOOKS } from "../../../places/levi/content/interiors/looks";
import { FACE } from "./layoutKit";
import type { InteriorLayout, Prop, RoomBuild } from "./layoutTypes";
import { ROOM_PAINTS, type RoomPaint } from "./roomPaint";

/** What a venue changes in the room its kind gives it. Seats, people, points and lamps stay: other players share them. A thing on the floor may add a wall of its own. */
export interface VenueLook {
  paint: RoomPaint;
  built?: Partial<RoomBuild>;
  /** front and top */
  counter?: [string, string];
  /** seat colour of the stools, chairs and armchairs */
  seats?: string;
  tables?: string;
  /** sofas, rugs and the blanket upstairs in a hotel */
  cloth?: [string, string];
  /** props of the usual room that make way: a type, or `type:words` for one sign */
  without?: string[];
  things: (room: MainRoom) => Prop[];
}

export interface MainRoom {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  h: number;
  /** the usual room's own props of a type, to put something in their place or beside them */
  usual: (type: string) => Prop[];
}

/** Length along the wall and depth of the things a player would otherwise walk into. */
const FOOTPRINT: Record<string, [number, number]> = {
  horse: [0.9, 0.85],
  bullwheel: [2.5, 0.3],
  savingsPig: [2.1, 1.3],
  viewStage: [4.8, 0.48],
  soupTins: [1.5, 1.5],
  kickSleds: [3.6, 1.75],
  crutchRack: [1.8, 0.4],
  coffeePump: [0.8, 0.45],
  guardedPot: [1.2, 0.42],
};
const footprint = ({ t, x, z, yaw = 0 }: Prop): InteriorLayout["solids"] => {
  if (!FOOTPRINT[t]) return [];
  const [w, d] = FOOTPRINT[t],
    cx = x - (Math.sin(yaw) * d) / 2,
    cz = z - (Math.cos(yaw) * d) / 2;
  const across = Math.abs(Math.cos(yaw)) > 0.5;
  const hw = (across ? w : d) / 2,
    hd = (across ? d : w) / 2;
  return [{ x0: cx - hw, z0: cz - hd, x1: cx + hw, z1: cz + hd }];
};

const SEATS = new Set(["stool", "chair", "armchair"]);
const TABLES = new Set(["table", "roundTable", "longTable", "booth", "bench"]);

function repaint(p: Prop, look: VenueLook): Prop {
  if (look.counter && p.t === "counter") return { ...p, c: look.counter[0], c2: look.counter[1] };
  if (look.counter && p.t === "backbar") return { ...p, c2: look.counter[1] };
  if (look.seats && SEATS.has(p.t)) return { ...p, c: look.seats };
  if (look.tables && TABLES.has(p.t)) return { ...p, c: look.tables };
  if (look.cloth && p.t === "sofa") return { ...p, c: look.cloth[0] };
  if (look.cloth && p.t === "rug") return { ...p, c: look.cloth[0], c2: look.cloth[1] };
  if (look.cloth && p.t === "bed") return { ...p, c2: look.cloth[0] };
  return p;
}

export const leavesOut = (look: VenueLook, p: Prop): boolean => !!look.without?.some((t) => t === p.t || t === `${p.t}:${p.s}`);

export function dressVenue(lay: InteriorLayout): void {
  const look = VENUE_LOOKS[lay.id];
  if (!look) return;
  const room = lay.rooms[0];
  Object.assign(room, ROOM_PAINTS[look.paint], { paint: look.paint, built: { ...room.built, ...look.built } });
  const upstairs = lay.kind === "hotel" && lay.rooms.find((r) => r.name === "Room");
  if (upstairs) Object.assign(upstairs, ROOM_PAINTS[look.paint], { paint: look.paint });
  const usual = lay.props;
  const { x0, z0, x1, z1, h } = room;
  const things = look.things({ x0, z0, x1, z1, h, usual: (type) => usual.filter((p) => p.t === type) });
  lay.solids = [...lay.solids, ...things.flatMap(footprint)];
  lay.props = [...usual.filter((p) => !leavesOut(look, p)).map((p) => repaint(p, look)), ...things];
}

/** A thing on a wall, `at` metres along it (x for the north and south walls, z for the others). */
export const onWall = (room: MainRoom, side: keyof typeof FACE, at: number, t: string, o: Partial<Prop> = {}): Prop => {
  const yaw = { north: FACE.south, south: FACE.north, east: FACE.east, west: FACE.west }[side];
  if (side === "north" || side === "south") return { t, x: at, z: side === "north" ? room.z0 + 0.03 : room.z1 - 0.03, yaw, ...o };
  return { t, x: side === "west" ? room.x0 + 0.03 : room.x1 - 0.03, z: at, yaw, ...o };
};
