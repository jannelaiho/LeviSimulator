/**
 * (sled) Where the sled hill is and what stands on it. Pure data, deterministic (every client builds the same hill),
 * no three.js.
 *
 * The place: the open, north-facing meadow slope just east of Lastenmaa (the children's area with its platter lift,
 * "Lastenmaan sompahissi", at the east end of the front slopes), ~650 m south-east of the hotel. Picked from the
 * height grid and the map data (tools in the sled-hill notes): a 90 m lane at ~19 % (10.5°, steeper at the very top)
 * that flattens into a ~3 % then level run-out, clear of every downhill piste (> 60 m), lift line (> 75 m), road
 * (> 25 m), building and the XC / footpath network, with thin forest only. Real Levi's sledging hill sits with the
 * kids' area at the front slopes too: this is the plausible stand-in on the terrain we have.
 *
 * Hill frame: s = metres down the hill from the top centre T along D, u = metres across (+ = east, i.e. the right
 * hand of someone sitting on a sled facing down). Everything below is given in (s, u) and turned into world x / z.
 */
export const T = { x: -876, z: -1345 };
const dl = Math.hypot(3, -93);
/** down the hill (unit, world x / z) */
export const D = { x: 3 / dl, z: -93 / dl };
/** across, + = east (right hand facing down) */
export const R = { x: -D.z, z: D.x };
/** facing down the hill (sim yaw: forward = (-sin yaw, -cos yaw)) */
export const YAW_DOWN = Math.atan2(-D.x, -D.z);

export const toWorld = (s: number, u: number): { x: number; z: number } => ({ x: T.x + D.x * s + R.x * u, z: T.z + D.z * s + R.z * u });
export const sOf = (x: number, z: number): number => (x - T.x) * D.x + (z - T.z) * D.z;
export const uOf = (x: number, z: number): number => (x - T.x) * R.x + (z - T.z) * R.z;

/** the two lanes: centre u, start s, end s (where the fences stop and the run-out opens) */
export const LANES = [
  { u: -3.5, name: "Family lane", wild: false },
  { u: 2.5, name: "Kamikaze lane", wild: true },
] as const;
export const LANE_HW = 2.6;
export const FENCE_W = -6.5;
export const FENCE_MID = -0.5;
export const FENCE_E = 5.5;
export const FENCE_S0 = 2;
export const FENCE_S1 = 88;
/** start gates (s), queue spots behind them */
export const GATE_S = 1;
/** the speed trap line and the run-out */
export const TRAP_S = 92;
export const RUNOUT_S1 = 147;
export const RUNOUT_U0 = -8.5;
export const RUNOUT_U1 = 12;
/** straw bales across the far end of the run-out and the soft snow bank behind them */
export const BALES_S = 149;
export const BANK_S = 152.5;
/** the magic carpet (conveyor) on the west side: bottom s, top s, u */
export const CARPET = { u: -10.5, s0: 96, s1: 3, hw: 0.55, speed: 2.4 }; // (sled2) was 1.6 (58 s up): ~39 s
/** walk-up path beside the carpet */
export const PATH_U = -13;
export const HUT = { s: -9, u: -13, yaw: YAW_DOWN, w: 3.2, d: 2.6 };
export const RACK = { s: -8, u: -9.2 };
export const FIRE = { s: 112, u: -16 };
export const SIGN = { s: 99, u: -17.5 };
/** kicker (snow bump) in the Kamikaze lane: s0 .. s1, height (m) */
export const KICKER = { s0: 52, s1: 59, u: 2.5, hw: 2.2, h: 0.55 };

/** Inside a lane (fenced part), and which one (-1 = none). */
export function laneAt(s: number, u: number): number {
  if (s < -2 || s > FENCE_S1 + 4) return -1;
  for (let i = 0; i < LANES.length; i++) if (Math.abs(u - LANES[i].u) <= LANE_HW + 0.4) return i;
  return -1;
}
/** On the groomed sled surface (lanes, the start area): packed and fast. */
export function onLanes(s: number, u: number): boolean {
  return s > -6 && s < TRAP_S + 2 && u > FENCE_W - 0.3 && u < FENCE_E + 0.3;
}
/** In the run-out (soft, ungroomed snow that brakes you). 0..1 how far in (ramps over the first 6 m). */
export function runoutAt(s: number, u: number): number {
  if (u < RUNOUT_U0 - 1 || u > RUNOUT_U1 + 1 || s < TRAP_S || s > BANK_S + 6) return 0;
  return Math.min(1, (s - TRAP_S) / 6);
}
/** Anywhere on the hill site (for NPC / loose-sled bookkeeping, the race, the patrol rules). */
export function onSite(x: number, z: number, margin = 0): boolean {
  const s = sOf(x, z),
    u = uOf(x, z);
  return s > -16 - margin && s < BANK_S + 8 + margin && u > -20 - margin && u < 16 + margin;
}

/** Extra height of the kicker at (x, z) (m, 0 elsewhere): a ramp up over its first 5 m, a short drop at the lip. */
export function bumpAt(x: number, z: number): number {
  const s = sOf(x, z),
    u = uOf(x, z);
  const k = KICKER;
  if (s < k.s0 || s > k.s1 || Math.abs(u - k.u) > k.hw) return 0;
  const across = Math.cos(((u - k.u) / k.hw) * Math.PI * 0.5);
  const t = (s - k.s0) / (k.s1 - k.s0);
  const along = t < 0.72 ? Math.sin((t / 0.72) * Math.PI * 0.5) : Math.max(0, 1 - (t - 0.72) / 0.28) ** 2;
  return k.h * along * across;
}

/** Fence lines (world segments) and their solids: [x0, z0, x1, z1] */
export function fenceLines(): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (const u of [FENCE_W, FENCE_MID, FENCE_E]) {
    const a = toWorld(u === FENCE_MID ? FENCE_S0 + 1 : FENCE_S0, u),
      b = toWorld(u === FENCE_MID ? FENCE_S1 - 6 : FENCE_S1, u);
    out.push([a.x, a.z, b.x, b.z]);
  }
  return out;
}

/** Straw bales: centre (world) + yaw, 1.9 x 0.9 m each. A curved row across the end of the run-out, two at each fence end. */
export function bales(): { x: number; z: number; yaw: number }[] {
  const out: { x: number; z: number; yaw: number }[] = [];
  const mid = (RUNOUT_U0 + RUNOUT_U1) / 2,
    half = (RUNOUT_U1 - RUNOUT_U0) / 2;
  for (let u = RUNOUT_U0 + 0.5; u <= RUNOUT_U1 - 0.4; u += 2.05) {
    const k = (u - mid) / half;
    const p = toWorld(BALES_S - k * k * 2.5, u);
    // tangent of the row in world x / z -> box yaw (local x = (cos yaw, -sin yaw), as queries.addBox / Object3D)
    const ds = (-2 * k * 2.5) / half;
    const tx = D.x * ds + R.x,
      tz = D.z * ds + R.z;
    out.push({ x: p.x, z: p.z, yaw: Math.atan2(-tz, tx) });
  }
  for (const u of [FENCE_W, FENCE_E]) {
    const p = toWorld(FENCE_S1 - 0.4, u + (u < 0 ? -0.75 : 0.75)); // outside the fence end: pads the post, not the lane
    out.push({ x: p.x, z: p.z, yaw: Math.atan2(-D.z, D.x) }); // long side down the hill
  }
  return out;
}

/** Floodlight poles (world) + the spot each lights. */
export function floods(): { x: number; z: number; tx: number; tz: number }[] {
  const pts: [number, number, number, number][] = [
    [18, 9, 30, -1],
    [58, 9, 66, 0],
    [112, 15, 118, 3],
    [40, -16.5, 48, -6],
    [92, -16.5, 104, -5],
  ];
  return pts.map(([s, u, ts, tu]) => {
    const a = toWorld(s, u),
      b = toWorld(ts, tu);
    return { x: a.x, z: a.z, tx: b.x, tz: b.z };
  });
}

/** Lamp light sources for the world's light pool / glow map (heights from the terrain). */
export function sledLights(heightAt: (x: number, z: number) => number): { x: number; y: number; z: number; tx: number; tz: number }[] {
  return floods().map((f) => ({ x: f.x + (f.tx - f.x) * 0.25, y: heightAt(f.x, f.z) + 9, z: f.z + (f.tz - f.z) * 0.25, tx: f.tx, tz: f.tz }));
}

/** Circles the forest keeps clear (flat x, z, r triples, as Props.avoid): the whole site plus a margin. */
export function sledClear(): number[] {
  const out: number[] = [];
  for (let s = -18; s <= BANK_S + 8; s += 7)
    for (let u = -21; u <= 16; u += 7) {
      const p = toWorld(s, u);
      out.push(p.x, p.z, 6.5);
    }
  return out;
}

/** Points along the walk-up path (bottom -> top): world x / z. */
export function walkUp(): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let s = 100; s >= -3; s -= 6) out.push(toWorld(s, PATH_U));
  return out;
}
