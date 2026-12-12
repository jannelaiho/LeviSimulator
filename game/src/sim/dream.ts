/**
 * The blackout dream: a drink blackout sometimes drops the player into a short playable nightmare before the wake-up.
 * It lives on the blackout (s.blackout.dream) so everything that waits out a blackout (commands, buses, encounters,
 * prompts, jumping) keeps waiting. While it runs the player walks the real village (others online see them
 * sleepwalking), a warm light glows at a hotel door ahead and something with antlers follows out of the fog, moving
 * only while the player's back is turned.
 * Reaching the light, being caught or running out of time ends it, and the blackout's wake-up takes over
 * (sim/stats.ts). step() leaves a blackout alone, so the feature (src/dream/dream.feature.ts) runs tickDream on each
 * fixed step before it; that keeps sim/index.ts, which every E2E test depends on, untouched. Plain state, no three.js.
 */
import { BLACKOUT_DREAM_ENABLED } from "../flags";
import { stepWalk } from "./physics";
import { rand } from "./state";
import type { SimInput, SimState, SimWorld } from "./types";

export type DreamEnd = "home" | "caught" | "time";

export interface Dream {
  /** real seconds since the dream began */
  t: number;
  /** the light the dream leads to, and the name of the place it hangs over */
  lx: number;
  lz: number;
  home: string;
  /** the thing in the fog */
  rx: number;
  rz: number;
  /** the camera's yaw at the last step: the thing holds still while the player looks its way */
  look: number;
  end: DreamEnd | null;
}

/** share of walking drink blackouts that turn into a dream; 0 leaves the blackout exactly as it was */
export const DREAM_CHANCE = BLACKOUT_DREAM_ENABLED ? 0.5 : 0;
/** real seconds before the dream gives up on the player */
export const DREAM_LEN = 75;
/** metres: near enough to the light to be home, near enough to the thing to be caught */
export const HOME_R = 4;
export const CAUGHT_R = 2.2;
/** metres the light is from the player, and the thing behind them, at the start */
const LIGHT_MIN = 60;
const LIGHT_MAX = 160;
const BEHIND = 32;
/** metres in front of a door the light hangs */
const DOOR_OUT = 3;

/** m/s the thing moves at while the player's back is turned: a walk at first, never quite a sprint on a road (7.8) */
export const chaseSpeed = (t: number): number => 3 + 4 * Math.min(1, t / 40);

/** The camera looks towards the thing (within 90° either side): it holds still while watched. */
export function watched(s: SimState, d: Dream): boolean {
  const p = s.player;
  return -Math.sin(d.look) * (d.rx - p.x) - Math.cos(d.look) * (d.rz - p.z) > 0;
}

export const dreaming = (s: SimState): boolean => !!s.blackout?.dream && !s.blackout.dream.end;

/** Only a walk outdoors can turn into a dream; skiing, driving, a lift or a bar stool blacks out as before. */
export function canDream(s: SimState): boolean {
  const p = s.player;
  return p.mode === "walk" && !s.interior && !p.venueId && !p.bench && !p.pee;
}

/** Rolls whether this blackout turns into a dream. Uses the sim RNG only when the dream is possible. */
export function rollDream(s: SimState, w: SimWorld): Dream | null {
  if (DREAM_CHANCE <= 0 || !canDream(s) || rand(s) >= DREAM_CHANCE) return null;
  return startDream(s, w);
}

/** Sets up the dream where the player stands: the light at the door of a hotel (any venue when there is none) 60 to 160 m away, the thing behind them. */
export function startDream(s: SimState, w: SimWorld): Dream {
  const p = s.player;
  let lx = p.x - Math.sin(p.yaw) * 90;
  let lz = p.z - Math.cos(p.yaw) * 90;
  let home = "a cabin in the trees";
  let best = -1;
  for (const v of w.features.venues) {
    const dx = v.door[0] - v.x;
    const dz = v.door[1] - v.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const x = v.door[0] + (dx / len) * DOOR_OUT;
    const z = v.door[1] + (dz / len) * DOOR_OUT;
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < LIGHT_MIN || d > LIGHT_MAX) continue;
    // a hotel beats any other door; among equals the roll picks
    const score = (v.kind === "hotel" ? 2 : 1) + rand(s);
    if (score > best) {
      best = score;
      lx = x;
      lz = z;
      home = v.name;
    }
  }
  const dx = lx - p.x;
  const dz = lz - p.z;
  const len = Math.hypot(dx, dz) || 1;
  p.vx = p.vy = p.vz = 0;
  p.speed = 0;
  // a little clarity, so the dream walks rather than staggers
  s.stats.intox = Math.min(s.stats.intox, 60);
  return { t: 0, lx, lz, home, rx: p.x - (dx / len) * BEHIND, rz: p.z - (dz / len) * BEHIND, look: p.yaw, end: null };
}

/** One fixed step of a running dream: the player walks, then the thing follows. */
export function tickDream(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const d = s.blackout?.dream;
  if (!d || d.end) return;
  d.look = inp.camYaw;
  if (s.player.mode === "walk") stepWalk(s, inp, w, dt);
  // a fall (a plough bank, a trip) leaves walk mode, and nothing steps a crash during a blackout: wake with a jolt
  if (s.player.mode !== "walk") d.end = "caught";
  else stepDream(s, dt);
}

/** The thing's move and the dream's end, after the player has walked. */
export function stepDream(s: SimState, dt: number): void {
  const d = s.blackout?.dream;
  if (!d || d.end) return;
  const p = s.player;
  d.t += dt;
  const dx = p.x - d.rx;
  const dz = p.z - d.rz;
  const gap = Math.hypot(dx, dz);
  const move = watched(s, d) ? 0 : Math.min(chaseSpeed(d.t) * dt, Math.max(0, gap - CAUGHT_R * 0.5));
  if (gap > 0.001 && move > 0) {
    d.rx += (dx / gap) * move;
    d.rz += (dz / gap) * move;
  }
  if (Math.hypot(p.x - d.lx, p.z - d.lz) < HOME_R) d.end = "home";
  else if (Math.hypot(p.x - d.rx, p.z - d.rz) < CAUGHT_R) d.end = "caught";
  else if (d.t >= DREAM_LEN) d.end = "time";
}
