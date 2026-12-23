import * as THREE from "three";
import { smooth01 } from "../math.ts";
import { recast } from "../npc/body/cast";
import { floorToChest, reachChest } from "../npc/reach";
import { FEAT, HELD_CLOTH, HELD_POLISH, HELD_POUR, HELD_SPOON, resetPose, type HandPose, type Look, type Pose } from "../npc/rig";
import { shirtLook } from "../npc/shirt";
import { chance, SIDE_STEP, sidle } from "./dance";
import type { InteriorLayout, Prop, Spot } from "./layoutTypes";

type Work = "bar" | "kitchen" | "desk";
/** What a member of staff stands at. */
export interface Station {
  work: Work;
  /** metres they step ahead of their spot, up to the counter */
  ahead: number;
  /** its height over the floor they stand on, 0 with nothing in front of them */
  top: number;
  /** side steps there is room for to the left (negative) and to the right */
  from: number;
  to: number;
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
  else if (p.t !== "grill") return null;
  const across = Math.abs(Math.sin(p.yaw ?? 0)) > 0.7;
  const hx = (across ? d : w) / 2,
    hz = (across ? w : d) / 2;
  return { x0: p.x - hx, x1: p.x + hx, z0: p.z + dz - hz, z1: p.z + dz + hz, y };
}

export function stationOf(lay: InteriorLayout, s: Spot): Station {
  const rx = Math.cos(s.yaw),
    rz = -Math.sin(s.yaw);
  const fx = -Math.sin(s.yaw),
    fz = -Math.cos(s.yaw);
  const tops = lay.props.map(worktop).filter((q) => q !== null);
  const topAt = (x: number, z: number): Top | undefined => tops.find((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1);
  const solidAt = (x: number, z: number): boolean => lay.solids.some((q) => x > q.x0 - ROOM && x < q.x1 + ROOM && z > q.z0 - ROOM && z < q.z1 + ROOM);
  const crowded = (x: number, z: number): boolean =>
    lay.spots.some((o) => o !== s && o.act === "staff" && Math.hypot(o.x - x, o.z - z) < 0.75 + MOST_STEPS * SIDE_STEP);
  let edge = 0;
  while (edge < FAR && !topAt(s.x + fx * edge, s.z + fz * edge)) edge += 0.02;
  const top = topAt(s.x + fx * edge, s.z + fz * edge);
  const ahead = top ? Math.max(0, edge - BELLY) : 0;
  const reach = (way: number): number => {
    if (!top) return 0;
    let n = 0;
    while (n < MOST_STEPS) {
      const d = way * (n + 1) * SIDE_STEP;
      const x = s.x + fx * ahead + rx * d,
        z = s.z + fz * ahead + rz * d;
      const hands = way * 0.25;
      if (solidAt(x, z) || crowded(x, z) || topAt(x + fx * (BELLY + 0.1) + rx * hands, z + fz * (BELLY + 0.1) + rz * hands) !== top) break;
      n++;
    }
    return n;
  };
  return {
    work: KITCHEN.has(s.role) ? "kitchen" : DESK.has(s.role) ? "desk" : "bar",
    ahead,
    top: top ? top.y - (s.y ?? 0) : 0,
    from: -reach(-1),
    to: reach(1),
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
const STEP_S = 0.55;
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const right = new THREE.Vector3();
const left = new THREE.Vector3();
const HANG_R = new THREE.Vector3(0.22, -0.16, -0.06);
const HANG_L = new THREE.Vector3(-0.22, -0.16, -0.06);
const TASKS = { bar: ["wipe", "polish", "pour", "polish", "look"], kitchen: ["stir", "stir", "wipe", "look"], desk: ["type", "type", "look"] } as const;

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

function place(st: Station, seed: number, slot: number): number {
  return st.from + Math.floor(chance(seed, slot + 0.5) * (st.to - st.from + 1));
}

/** Goes about the work behind a counter: a few steps along it, then something to do, then the next. */
export function staffPose(p: Pose, t: number, seed: number, st: Station): Pose {
  resetPose(p);
  const clock = t / SLOT_S + chance(seed, 5);
  const slot = Math.floor(clock);
  const u = (clock - slot) * SLOT_S;
  const was = place(st, seed, slot - 1),
    now = place(st, seed, slot);
  const long = Math.abs(now - was) * STEP_S;
  const at = u < long ? mix(was, now, u / long) : now;
  aside = at * SIDE_STEP;
  sidle(p, at, now > was);

  const k = smooth01((u - long - 0.1) / 0.6) * (1 - smooth01((u - SLOT_S + 0.7) / 0.6));
  const tasks = TASKS[st.work];
  let task: string = tasks[Math.floor(chance(seed, slot) * tasks.length)];
  if (!st.top && task !== "look") task = st.work === "bar" ? "polish" : "look";
  const breath = Math.sin(t * 1.7 + seed) * 0.012;
  p.torsoPitch = 0.02 + breath;
  p.headYaw = Math.sin(t * 0.43 + seed) * 0.45 * (1 - k * 0.8);
  p.headPitch = 0.02;
  const hold = p as HandPose;
  let grip = 0,
    code = 0,
    twist = 0.3,
    twistR = 0.3;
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
    right.set(0.07 + Math.sin(w) * 0.022 * rub, 0.23 + Math.cos(w) * 0.03 * rub - lit * 0.12, -0.29);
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
  } else if (task === "stir") {
    p.torsoPitch += 0.14 * k;
    p.headPitch += 0.28 * k;
    const w = t * 4.2;
    floorToChest(p, right.set(0.12 + Math.sin(w) * 0.05, top + 0.2, -BELLY - 0.1 + Math.cos(w) * 0.05));
    floorToChest(p, left.set(-0.2, top + 0.05, -BELLY - 0.12));
    code = HELD_SPOON;
    grip = 0.7;
  } else if (task === "type") {
    p.torsoPitch += 0.08 * k;
    p.headPitch += 0.2 * k;
    floorToChest(p, right.set(0.12, top + 0.05 + Math.max(0, Math.sin(t * 11)) * 0.018, -BELLY - 0.14));
    floorToChest(p, left.set(-0.12, top + 0.05 + Math.max(0, Math.sin(t * 9 + 2)) * 0.018, -BELLY - 0.14));
    grip = 0.25;
  } else {
    right.copy(HANG_R);
    left.copy(HANG_L);
  }
  overEdge(right, HANG_R, k);
  overEdge(left, HANG_L, k);
  reachChest(p, false, right.x, right.y, right.z, mix(0.1, twistR, k));
  reachChest(p, true, left.x, left.y, left.z, mix(0.1, twist, k));
  p.fistL = p.fistR = mix(0.15, grip, k);
  if (code && k > 0.35) hold.held = code;
  return p;
}
