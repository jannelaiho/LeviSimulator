import * as THREE from "three";
import { smooth01 } from "../math.ts";
import { recast } from "../npc/body/cast";
import { floorToChest, PALM, reachChest } from "../npc/reach";
import { FEAT, HELD_CLOTH, HELD_POLISH, HELD_POUR, HELD_SPOON, resetPose, type HandPose, type Look, type Pose } from "../npc/rig";
import { shirtLook } from "../npc/shirt";
import { chance, SIDE_STEP, sidle } from "./dance";
import type { InteriorLayout, Prop, Spot } from "./layoutTypes";

type Work = "bar" | "kitchen" | "desk" | "till";
/** Something on the worktop that hands go to: a pot, a plate or a till. Metres from the middle of the body, the height from the floor. */
interface Task {
  x: number;
  ahead: number;
  y: number;
  till: boolean;
}
interface Place {
  /** side steps from the spot, to the left negative */
  step: number;
  /** nothing in the way on the worktop */
  clear: boolean;
  at: Task | null;
}
/** What a member of staff stands at. */
export interface Station {
  work: Work;
  /** metres they step ahead of their spot, up to the counter */
  ahead: number;
  /** its height over the floor they stand on, 0 with nothing in front of them */
  top: number;
  /** where along it there is something to do, at least one */
  places: Place[];
}

const KITCHEN = new Set(["chef", "cook"]);
const CHEF_WHITE = new THREE.Color("#eeece6");
const DESK = new Set(["receptionist", "rental clerk", "cashier", "lost luggage"]);
/** Between the middle of the body and the edge of the counter. */
const BELLY = 0.26;
const ROOM = 0.18;
const FAR = 1.1;
const MOST_STEPS = 3;

interface Top {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y: number;
}
function boxOf(x: number, z: number, w: number, d: number, yaw = 0): Omit<Top, "y"> {
  const across = Math.abs(Math.sin(yaw)) > 0.7;
  const hx = (across ? d : w) / 2,
    hz = (across ? w : d) / 2;
  return { x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz };
}
/** The worktop of a prop as build.ts draws it. */
function worktop(p: Prop): Top | null {
  let w = p.w ?? 3,
    d = p.d ?? 0.7,
    y = 0.94,
    dz = 0;
  if (p.t === "counter") y = (p.h ?? 1.1) + 0.01;
  else if (p.t === "pass") y = 1.02;
  else if (p.t === "checkout") (w = 0.8), (d = 2);
  else if (p.t === "kitchen") (w -= 0.4), (dz = -0.8);
  else if (p.t === "tkBuffet") (w += 0.1), (d = 1), (y = 0.92);
  else if (p.t !== "grill") return null;
  return { ...boxOf(p.x, p.z + dz, w, d, p.yaw), y };
}

/** In the prop's own axes: middle and size, and the height of a pot, plate or till over the worktop. */
interface Thing {
  x: number;
  z: number;
  w: number;
  d: number;
  h?: number;
  till?: boolean;
}
const pots = (n: number, x0: number, gap: number, z: number, r: number, h: number): Thing[] =>
  Array.from({ length: n }, (_, i) => ({ x: x0 + i * gap, z, w: r * 2, d: r * 2, h }));
const BUFFET_DISH = [undefined, 0.15, 0.04, 0.17];
/** What build.ts, tuikku.ts and clubProps.ts draw on top of a worktop. */
const ON_TOP: Record<string, (p: Prop) => Thing[]> = {
  pastryCase: (p) => [{ x: 0, z: 0, w: p.w ?? 1.2, d: 0.5 }],
  hotCase: () => [{ x: 0, z: 0, w: 0.9, d: 0.45 }],
  register: () => [{ x: 0, z: 0, w: 0.35, d: 0.3, h: 0.12, till: true }],
  taps: (p) => [{ x: 0, z: 0.09, w: (p.n ?? 4) * 0.16 + 0.1, d: 0.3 }],
  tkMunkki: () => [{ x: 0, z: 0, w: 0.84, d: 0.84 }],
  tkSoup: () => [
    { x: 0, z: -0.3, w: 0.42, d: 0.42 },
    { x: 0, z: 0.3, w: 0.42, d: 0.42 },
    { x: 0, z: -0.6, w: 0.35, d: 0.3 },
  ],
  tkBuffet: (p) => pots(Math.ceil(((p.w ?? 6) - 0.75) / 0.7), -(p.w ?? 6) / 2 + 0.45, 0.7, 0, 0.24, 0.15).map((q, i) => ({ ...q, h: BUFFET_DISH[i % 4] })),
  checkout: () => [{ x: -0.2, z: -0.6, w: 0.3, d: 0.3, h: 0.25, till: true }],
  pass: (p) => pots(3, -(p.w ?? 2.4) / 2 + 0.5, ((p.w ?? 2.4) - 1) / 2, 0.05, 0.14, 0.08),
  kitchen: () => pots(3, -1, 0.9, -0.8, 0.16, 0.15),
  grill: (p) => [
    ...pots(4, -0.35, 0.24, 0.02, 0.07, 0.04),
    { x: -(p.w ?? 3) / 2 + 0.46, z: -0.1, w: 0.62, d: 0.7 },
    { x: (p.w ?? 3) / 2 - 0.45, z: 0, w: 0.5, d: 0.5 },
  ],
};
/** How far over the worktop and to either side the hands go. */
const HANDS_OVER = 0.3;
const HANDS_WIDE = 0.34;
/** From the middle of a till to its keys. */
const KEYS = 0.08;

export function stationOf(lay: InteriorLayout, s: Spot): Station {
  const rx = Math.cos(s.yaw),
    rz = -Math.sin(s.yaw);
  const fx = -Math.sin(s.yaw),
    fz = -Math.cos(s.yaw);
  const tops = lay.props.map(worktop).filter((q) => q !== null);
  const topAt = (x: number, z: number): Top | undefined => tops.find((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1);
  const behind = lay.props.filter((p) => p.t === "coffeeMachine").map((p) => boxOf(p.x, p.z, 0.7, 0.55, p.yaw));
  const solidAt = (x: number, z: number): boolean =>
    [...lay.solids, ...behind].some((q) => x > q.x0 - ROOM && x < q.x1 + ROOM && z > q.z0 - ROOM && z < q.z1 + ROOM);
  const crowded = (x: number, z: number): boolean =>
    lay.spots.some((o) => o !== s && o.act === "staff" && Math.hypot(o.x - x, o.z - z) < 0.75 + MOST_STEPS * SIDE_STEP);
  let edge = 0;
  while (edge < FAR && !topAt(s.x + fx * edge, s.z + fz * edge)) edge += 0.02;
  const top = topAt(s.x + fx * edge, s.z + fz * edge);
  const ahead = top ? Math.max(0, edge - BELLY) : 0;
  const height = top ? top.y - (s.y ?? 0) : 0;

  const things = lay.props.flatMap((p) => {
    const cos = Math.cos(p.yaw ?? 0),
      sin = Math.sin(p.yaw ?? 0);
    return (ON_TOP[p.t]?.(p) ?? []).flatMap((q) => {
      const wx = p.x + q.x * cos + q.z * sin,
        wz = p.z - q.x * sin + q.z * cos;
      if (!top || topAt(wx, wz) !== top) return [];
      const turned = Math.abs(cos * rx - sin * rz) < 0.7;
      return {
        x: (wx - s.x) * rx + (wz - s.z) * rz,
        ahead: (wx - s.x) * fx + (wz - s.z) * fz - ahead,
        halfW: (turned ? q.d : q.w) / 2,
        halfD: (turned ? q.w : q.d) / 2,
        h: q.h,
        till: !!q.till,
      };
    });
  });
  const placeAt = (step: number): Place => {
    const x = step * SIDE_STEP;
    let at: Task | null = null;
    for (const q of things)
      if (q.h !== undefined && Math.abs(q.x - x) < SIDE_STEP / 2 + 0.01 && (!at || Math.abs(q.x - x) < Math.abs(at.x)))
        at = { x: q.x - x, ahead: q.till ? q.ahead - KEYS : q.ahead, y: height + q.h, till: q.till };
    const clear = !!top && !things.some((q) => Math.abs(q.x - x) < q.halfW + HANDS_WIDE && q.ahead - q.halfD < BELLY + HANDS_OVER);
    return { step, clear, at };
  };
  const useful = (q: Place): boolean => q.clear || !!q.at;
  const places = [placeAt(0)].filter(useful);
  for (const way of top ? [-1, 1] : [])
    for (let n = 1; n <= MOST_STEPS; n++) {
      const d = way * n * SIDE_STEP;
      const x = s.x + fx * ahead + rx * d,
        z = s.z + fz * ahead + rz * d;
      const hands = way * 0.25;
      if (solidAt(x, z) || crowded(x, z) || topAt(x + fx * (BELLY + 0.1) + rx * hands, z + fz * (BELLY + 0.1) + rz * hands) !== top) break;
      const q = placeAt(way * n);
      if (useful(q)) places.push(q);
    }
  return {
    work: KITCHEN.has(s.role) ? "kitchen" : !DESK.has(s.role) ? "bar" : places.some((q) => q.at?.till) ? "till" : "desk",
    ahead,
    top: height,
    places: places.length ? places : [{ step: 0, clear: false, at: null }],
  };
}

/** Dressed for indoors: the shirt of the house, no hat, gloves or rucksack. */
export function staffLook(look: Look, role: string): Look {
  const shirt = shirtLook(look);
  const jacket = KITCHEN.has(role) ? CHEF_WHITE : look.jacket;
  return recast(
    { ...shirt, jacket, scarf: jacket, accent: jacket, feat: (shirt.feat ?? 0) & ~FEAT.TWO_TONE, scale: 1, stoop: 0 },
    { slump: 0, leanBack: 0, wide: 0, belly: 0, stance: 0 },
  );
}

const SLOT_S = 9;
const SPOON_TIP = 0.3;
const STEP_S = 0.55;
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const right = new THREE.Vector3();
const left = new THREE.Vector3();
const HANG_R = new THREE.Vector3(0.22, -0.16, -0.06);
const HANG_L = new THREE.Vector3(-0.22, -0.16, -0.06);
const TASKS = { bar: ["wipe", "polish", "pour", "polish", "look"], kitchen: ["wipe", "look"], desk: ["type", "type", "look"], till: ["wipe", "look"] } as const;

let aside = 0;
/** Metres to the right of their spot of the one posed last. */
export const staffAside = (): number => aside;

/** From hanging at the side to the work with `k`: up first, then ahead over the edge of the counter. */
function overEdge(to: THREE.Vector3, from: THREE.Vector3, k: number): void {
  to.y = mix(from.y, to.y, smooth01(k * 1.7));
  const ahead = smooth01((k - 0.3) / 0.7);
  to.x = mix(from.x, to.x, ahead);
  to.z = mix(from.z, to.z, ahead);
}

function placeOf(st: Station, seed: number, slot: number): Place {
  return st.places[Math.floor(chance(seed, slot + 0.5) * st.places.length)];
}

/** Goes about the work behind a counter: a few steps along it, then something to do, then the next. */
export function staffPose(p: Pose, t: number, seed: number, st: Station, bulk = 1): Pose {
  resetPose(p);
  const clock = t / SLOT_S + chance(seed, 5);
  const slot = Math.floor(clock);
  const u = (clock - slot) * SLOT_S;
  const was = placeOf(st, seed, slot - 1).step;
  const here = placeOf(st, seed, slot),
    now = here.step;
  const long = Math.abs(now - was) * STEP_S;
  const at = u < long ? mix(was, now, u / long) : now;
  aside = at * SIDE_STEP;
  sidle(p, at, now > was);

  const k = smooth01((u - long - 0.1) / 0.6) * (1 - smooth01((u - SLOT_S + 0.7) / 0.6));
  const tasks = TASKS[st.work];
  const roll = chance(seed, slot);
  let task: string = tasks[Math.floor(roll * tasks.length)];
  if (here.at && (!here.clear || roll < 0.75)) task = roll > 0.85 ? "look" : here.at.till ? "type" : "stir";
  else if (!here.clear && task !== "look") task = st.work === "bar" && !st.top ? "polish" : "look";
  const breath = Math.sin(t * 1.7 + seed) * 0.012;
  p.torsoPitch = 0.02 + breath;
  p.headYaw = Math.sin(t * 0.43 + seed) * 0.45 * (1 - k * 0.8);
  p.headPitch = 0.02;
  const hold = p as HandPose;
  let grip = 0,
    code = 0,
    twist = 0.3,
    twistR = 0.3,
    past = PALM;
  const top = st.top;
  if (task === "wipe") {
    p.torsoPitch += 0.24 * k;
    p.headPitch += 0.24 * k;
    const w = t * 3.6;
    p.torsoYaw = Math.sin(w) * 0.05 * k;
    floorToChest(p, right.set(0.1 + Math.sin(w) * 0.17, top + 0.035, -BELLY - 0.16 - Math.cos(w) * 0.06));
    floorToChest(p, left.set(-0.26, top + 0.04, -BELLY - 0.06));
    code = HELD_CLOTH;
    grip = 0.2;
  } else if (task === "polish") {
    const lit = smooth01((u - 6) / 0.6) * (1 - smooth01((u - 7.6) / 0.5));
    const w = t * 7;
    const rub = 1 - lit;
    p.headPitch += mix(0.26, -0.16, lit) * k;
    left.set(-0.06, mix(0.2, 0.5, lit), mix(-0.27, -0.36, lit));
    right.set(0.07 + Math.sin(w) * 0.022 * rub, 0.23 + Math.cos(w) * 0.03 * rub - lit * 0.03, -0.29);
    code = HELD_POLISH;
    grip = 0.55;
    twist = twistR = 0.5;
  } else if (task === "pour") {
    const tip = smooth01((u - long - 1.2) / 0.8) * (1 - smooth01((u - 6.4) / 0.8));
    p.torsoPitch += 0.1 * k;
    p.headPitch += 0.26 * k;
    floorToChest(p, left.set(0.1, top + 0.07, -BELLY - 0.26));
    floorToChest(p, right.set(0.21, top + mix(0.1, 0.22, tip), -BELLY - mix(0.12, 0.04, tip)));
    hold.heldTilt = -1.95 * tip;
    code = HELD_POUR;
    grip = 0.6;
    twistR = -0.3;
  } else if (task === "stir" && here.at) {
    p.torsoPitch += 0.14 * k;
    p.headPitch += 0.28 * k;
    const w = t * 4.2;
    floorToChest(p, right.set(here.at.x + Math.sin(w) * 0.05, here.at.y, -here.at.ahead + Math.cos(w) * 0.04));
    left.copy(HANG_L);
    past = mix(PALM, SPOON_TIP, k);
    code = HELD_SPOON;
    grip = 0.7;
  } else if (task === "type") {
    p.torsoPitch += 0.08 * k;
    p.headPitch += 0.2 * k;
    const x = here.at?.x ?? 0,
      y = (here.at?.y ?? top) + 0.05,
      z = here.at ? -here.at.ahead : -BELLY - 0.14;
    floorToChest(p, right.set(x + 0.08, y + Math.max(0, Math.sin(t * 11)) * 0.018, z));
    floorToChest(p, left.set(x - 0.08, y + Math.max(0, Math.sin(t * 9 + 2)) * 0.018, z));
    grip = 0.25;
  } else {
    right.copy(HANG_R);
    left.copy(HANG_L);
  }
  overEdge(right, HANG_R, k);
  overEdge(left, HANG_L, k);
  reachChest(p, false, right.x, right.y, right.z, mix(0.1, twistR, k), bulk, past);
  reachChest(p, true, left.x, left.y, left.z, mix(0.1, twist, k), bulk);
  p.fistL = p.fistR = mix(0.15, grip, k);
  hold.steady = k;
  if (code && k > 0.35) hold.held = code;
  return p;
}
