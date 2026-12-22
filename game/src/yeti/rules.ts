export type YetiState = "wander" | "curious" | "wave" | "leave" | "bolt";
export type YetiEvent = "notice" | "wave" | "bolt" | "leave";

export interface YetiBrain {
  state: YetiState;
  st: number;
  x: number;
  z: number;
  yaw: number;
  tx: number;
  tz: number;
  v: number;
  calm: number;
}

export const NOTICE_M = 38;
export const STAND_M = 13;
export const STARTLE_M = 6;
/** An engine is loud, so a vehicle startles it from further off, but a slow roll still counts as calm. */
export const STARTLE_VEHICLE_M = 10;
const CALM_SPEED_VEHICLE = 4;
const WALK = 1.3;
const APPROACH = 1.1;
const LEAVE = 2.2;
const BOLT = 6.5;
const CALM_SPEED = 1.6;
const CALM_S = 4;
const WAVE_S = 4.5;
const TURN = 3.2;
const SHUT_IN_S = 2;
const SHUT_IN_M = 6;

export const yawTo = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

function turn(b: YetiBrain, want: number, dt: number): void {
  let d = want - b.yaw;
  d -= Math.PI * 2 * Math.round(d / (Math.PI * 2));
  const k = TURN * dt;
  b.yaw += Math.abs(d) < k ? d : Math.sign(d) * k;
}

function go(b: YetiBrain, tx: number, tz: number, speed: number, dt: number): void {
  turn(b, yawTo(tx - b.x, tz - b.z), dt);
  b.v = speed;
  b.x += -Math.sin(b.yaw) * speed * dt;
  b.z += -Math.cos(b.yaw) * speed * dt;
}

function awayFrom(b: YetiBrain, px: number, pz: number, pick: () => number): void {
  const a = Math.atan2(b.z - pz, b.x - px) + (pick() - 0.5) * 0.8;
  b.tx = b.x + Math.cos(a) * 200;
  b.tz = b.z + Math.sin(a) * 200;
}

export interface Held {
  x: number;
  z: number;
  s: number;
}

export const isGoing = (b: YetiBrain): boolean => b.state === "bolt" || b.state === "leave";

/** real seconds spent pushing at things without getting further than a few metres, so trees passed on the way never add up */
export function heldFor(h: Held, b: YetiBrain, dt: number): number {
  if (Math.hypot(b.x - h.x, b.z - h.z) > SHUT_IN_M) {
    h.x = b.x;
    h.z = b.z;
    h.s = 0;
  }
  h.s += dt;
  return h.s;
}

/** a new goal when something is in its way: anywhere, or while it goes away not back towards the player unless `held` seconds show it is shut in */
export function wayRound(b: YetiBrain, px: number, pz: number, pick: () => number, held = 0): void {
  const a = isGoing(b) ? Math.atan2(b.z - pz, b.x - px) + (pick() - 0.5) * Math.min(Math.PI * 2, 3 + Math.max(0, held - SHUT_IN_S) * 3) : pick() * Math.PI * 2;
  b.tx = b.x + Math.cos(a) * 60;
  b.tz = b.z + Math.sin(a) * 60;
}

export function stepYeti(b: YetiBrain, dt: number, px: number, pz: number, pspeed: number, pick: () => number, vehicle = false): YetiEvent | null {
  const d = Math.hypot(px - b.x, pz - b.z);
  b.st += dt;
  b.v = 0;
  if (isGoing(b)) {
    // a player who follows it to its goal just sends it on again, so it never circles
    if (Math.hypot(b.tx - b.x, b.tz - b.z) < 15) awayFrom(b, px, pz, pick);
    go(b, b.tx, b.tz, b.state === "bolt" ? BOLT : LEAVE, dt);
    return null;
  }
  if (b.state !== "wander" && (d < (vehicle ? STARTLE_VEHICLE_M : STARTLE_M) || (!vehicle && pspeed > 6 && d < 20))) {
    b.state = "bolt";
    b.st = 0;
    awayFrom(b, px, pz, pick);
    return "bolt";
  }
  if (b.state === "wander") {
    if (Math.hypot(b.tx - b.x, b.tz - b.z) < 3) {
      const a = pick() * Math.PI * 2;
      const r = 20 + pick() * 30;
      b.tx = b.x + Math.cos(a) * r;
      b.tz = b.z + Math.sin(a) * r;
    }
    go(b, b.tx, b.tz, WALK, dt);
    if (d < NOTICE_M) {
      b.state = "curious";
      b.st = 0;
      b.calm = 0;
      return "notice";
    }
    return null;
  }
  turn(b, yawTo(px - b.x, pz - b.z), dt);
  if (b.state === "curious") {
    if (d > STAND_M) go(b, px, pz, APPROACH, dt);
    if (d > NOTICE_M * 2) {
      b.state = "wander";
      return null;
    }
    b.calm = pspeed < (vehicle ? CALM_SPEED_VEHICLE : CALM_SPEED) && d <= STAND_M + 4 ? b.calm + dt : 0;
    if (b.calm >= CALM_S) {
      b.state = "wave";
      b.st = 0;
      return "wave";
    }
    return null;
  }
  if (b.st >= WAVE_S) {
    b.state = "leave";
    b.st = 0;
    awayFrom(b, px, pz, pick);
    return "leave";
  }
  return null;
}

export const YETI_LOOT = [
  { id: "yeti_parka", name: "Yeti-fur parka" },
  { id: "yeti_hat", name: "Yeti-fur hat" },
  { id: "yeti_scarf", name: "Yeti-fur scarf" },
] as const;
export const YETI_DROP_CHANCE = 0.12;

/** The piece a photo yields, or null: the first piece is certain, later ones are rare and never repeat. `roll` is 0..1. */
export function yetiDrop(have: readonly string[], roll: number): (typeof YETI_LOOT)[number] | null {
  const next = YETI_LOOT.find((l) => !have.includes(l.id));
  if (!next) return null;
  return next === YETI_LOOT[0] || roll < YETI_DROP_CHANCE ? next : null;
}

export const FOUND_DIST = 30;
export const foundIt = (dist: number, onScreen: boolean): boolean => onScreen && dist < FOUND_DIST;
