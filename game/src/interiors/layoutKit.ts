import { hashStr } from "../seeded";
import { Rng as Rand } from "../npc/rng";
import type {
  Point,
  Prop,
  Room,
  Opening,
  Platform,
  Seat,
  Spot,
  RoomBuild,
  LightDef,
  InteriorLayout,
  PointKind,
  SpotAct,
  Rect,
  InteriorKind,
} from "./layoutTypes";

export { Rand, hashStr };

const PI = Math.PI;
const H_PI = PI / 2;
export const FACE = { north: 0, south: PI, east: H_PI, west: -H_PI } as const;

export const LOG_ROOM: RoomBuild = { floor: "boards", wall: "logs", ceil: "panels" };
export const PANELLED_ROOM: RoomBuild = { floor: "boards", wall: "panels", ceil: "panels" };
export const TILED_ROOM: RoomBuild = { floor: "tiles", wall: "plaster", ceil: "plaster" };
export const PLASTERED_ROOM: RoomBuild = { floor: "boards", wall: "plaster", ceil: "plaster" };
export const PAINTED_ROOM: RoomBuild = { floor: "paintedBoards", wall: "plaster", ceil: "plaster" };
export const CLUB_ROOM: RoomBuild = { floor: "smooth", wall: "plaster", ceil: "plaster" };
export const YARD: RoomBuild = { floor: "snow", wall: "none", ceil: "none" };

/** Metres people sit in front of the middle of their seat, to have the back behind them and not in them. */
const AHEAD_OF_BACK: Record<string, number> = { booth: 0.05, sofa: 0.05, retroBooth: 0.04, vipBooth: 0.03 };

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

  room(
    name: string,
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    h: number,
    floor: string,
    wall: string,
    ceil: string,
    built: RoomBuild,
    extra: Pick<Room, "closed" | "outdoor"> = {},
  ): Room {
    const room: Room = { name, x0, z0, x1, z1, h, floor, wall, ceil, built, ...extra };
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
  prop(t: string, x: number, z: number, o: Partial<Prop> = {}): Prop {
    const p: Prop = { t, x, z, ...o };
    this.props.push(p);
    return p;
  }
  seat(x: number, z: number, yaw: number, y: number, type: Seat["type"]): number {
    this.seats.push({ x, z, yaw, y, type });
    return this.seats.length - 1;
  }
  point(kind: PointKind, x: number, z: number, r: number, label: string, to?: Point["to"], leaves?: boolean): void {
    this.points.push({ kind, x, z, r, label, to, leaves });
  }
  spot(x: number, z: number, yaw: number, act: SpotAct, p: number, role: string, o: Partial<Spot> = {}): void {
    this.spots.push({ x, z, yaw, act, p, role, ...o });
  }
  light(x: number, y: number, z: number, color: string, i: number, dist: number, fx?: LightDef["fx"]): void {
    this.lights.push({ x, y, z, color, i, dist, fx });
  }
  seatNpc(x: number, z: number, yaw: number, y: number, type: Seat["type"], p: number, role = "patron", act: SpotAct = "sit", outfit?: Spot["outfit"]): number {
    const i = this.seat(x, z, yaw, y, type);
    this.spot(x, z, yaw, act, p, role, { seat: i, outfit });
    return i;
  }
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
      const yaw = Math.atan2(dx, dz);
      this.prop("chair", cx, cz, { yaw, c: opts.chair ?? "#5b3b22", s: opts.fur ? "fur" : "" });
      this.seatNpc(cx, cz, yaw, 0.47, "chair", (opts.pBase ?? 0.15) + this.r.next() * 0.8, opts.role ?? "patron");
    }
  }
  private aheadOfBack(s: Seat): number | undefined {
    if (s.type !== "bench" && s.type !== "sofa") return undefined;
    const p = this.props.find((q) => q.t in AHEAD_OF_BACK && Math.hypot(q.x - s.x, q.z - s.z) < 1.4);
    return p && AHEAD_OF_BACK[p.t];
  }
  build(
    kind: InteriorKind,
    id: string,
    name: string,
    greeting: string,
    seed: number,
    extra: Pick<InteriorLayout, "hemi" | "background" | "spawn" | "music">,
  ): InteriorLayout {
    for (const s of this.seats) s.ahead ??= this.aheadOfBack(s);
    for (const s of this.seats) s.feet ??= this.platforms.find((p) => s.x > p.x0 && s.x < p.x1 && s.z > p.z0 && s.z < p.z1)?.h;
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
      lights: this.lights,
      ...extra,
    };
  }
}

export const STOOL_Y = 0.76;

export function exitDoor(l: L, x: number, D: number, w = 1.5, color = "#5a3a22"): void {
  l.door(x, D / 2, "x", w, color, true);
  l.point("exit", x, D / 2 - 0.45, 0.8, "Go back outside");
  l.prop("doormat", x, D / 2 - 0.7, { w: w + 0.2, d: 0.8 });
  l.prop("exitSign", x, D / 2 - 0.06, { y: 2.45, yaw: 0 });
}
