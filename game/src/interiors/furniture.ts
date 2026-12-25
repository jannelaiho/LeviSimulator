import type { InteriorLayout, Prop, Rect } from "./layoutTypes";

const half = (x: number, z: number): Rect => ({ x0: -x, z0: -z, x1: x, z1: z });
const alongWall = (deep: number) => (p: Prop) => [half((p.w ?? 2) / 2, deep)];

/** Room taken on the floor by the pieces the layouts give no wall or a too small one, in the piece's own axes before it is turned. */
const TAKES: Record<string, (p: Prop) => Rect[]> = {
  armchair: () => [half(0.27, 0.23)],
  backShelf: alongWall(0.22),
  backbar: alongWall(0.22),
  bear: () => [{ x0: -0.5, z0: -0.5, x1: 0.5, z1: 0.35 }],
  bootRow: alongWall(0.18),
  bootWall: alongWall(0.2),
  bucket: () => [half(0.16, 0.16)],
  cart: () => [{ x0: -0.25, z0: 0.35, x1: 0.25, z1: 0.47 }],
  coatRack: ({ n = 3 }) => [{ x0: -0.3, z0: -0.2 * n, x1: 0.1, z1: 0.2 * n }],
  coffeeMachine: () => [half(0.35, 0.25)],
  cuckooClock: () => [{ x0: -0.6, z0: -0.42, x1: 0.6, z1: 0 }],
  fireplace: () => [{ x0: 0.9, z0: -0.2, x1: 1.27, z1: 0.4 }],
  iceWalls: ({ w = 5, d = 5 }) => [
    { x0: -w / 2, z0: -d / 2, x1: w / 2, z1: -d / 2 + 0.16 },
    { x0: -w / 2, z0: d / 2 - 0.16, x1: w / 2, z1: d / 2 },
    { x0: w / 2 - 0.16, z0: -d / 2, x1: w / 2, z1: d / 2 },
    { x0: -w / 2, z0: d / 2 - 0.95, x1: -w / 2 + 0.75, z1: d / 2 },
  ],
  lantern: () => [half(0.16, 0.16)],
  monitor: () => [{ x0: -0.45, z0: -0.27, x1: 0.45, z1: 0.16 }],
  grill: alongWall(0.35),
  helmetShelf: alongWall(0.2),
  liftChair: () => [{ x0: -0.75, z0: -0.2, x1: 0.75, z1: 0.34 }],
  micStand: () => [half(0.03, 0.03)],
  nightstand: () => [half(0.23, 0.2)],
  pizzaOven: () => [half(0.7, 0.55)],
  retroDj: () => [{ x0: 0.6, z0: -0.8, x1: 1.1, z1: -0.4 }],
  sofa: (p) => [half((p.w ?? 2) / 2, 0.36)],
  speaker: () => [half(0.28, 0.23)],
  tkGlassWall: ({ w = 6 }) => [{ x0: -w / 2, z0: -0.14, x1: w / 2, z1: 0.1 }],
  tkTrayRail: (p) => [half(0.16, (p.w ?? 4) / 2)],
};

function turned({ x0, z0, x1, z1 }: Rect, { x, z, yaw = 0 }: Prop): Rect {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const xs = [x0 * c + z0 * s, x0 * c + z1 * s, x1 * c + z0 * s, x1 * c + z1 * s],
    zs = [-x0 * s + z0 * c, -x0 * s + z1 * c, -x1 * s + z0 * c, -x1 * s + z1 * c];
  return { x0: x + Math.min(...xs), z0: z + Math.min(...zs), x1: x + Math.max(...xs), z1: z + Math.max(...zs) };
}

/** Appends walls for the furniture. Last of all: where guests stand, and so what friends see, does not move with it. */
export function standFurniture(lay: InteriorLayout): void {
  lay.solids = [...lay.solids, ...lay.props.flatMap((p) => (TAKES[p.t]?.(p) ?? []).map((r) => turned(r, p)))];
}

export interface Chair {
  x: number;
  z: number;
  r: number;
}
/** Less than half as wide as they are, so that the aisles between the tables stay open. */
const CHAIR_R: Record<string, number> = { chair: 0.14, stool: 0.18 };
/** Inside this somebody has just got up from the chair and can walk off it. */
export const OFF_CHAIR_M = 0.2;
export const chairsOf = (lay: InteriorLayout): Chair[] => lay.props.flatMap(({ t, x, z }) => (CHAIR_R[t] ? [{ x, z, r: CHAIR_R[t] }] : []));
