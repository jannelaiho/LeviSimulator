/** Simulation entry point: fixed-timestep step function. No three.js. */
import { applyCommand } from "./commands";
import { stepCrashed, stepInside, stepJumpCharge, stepLift, stepSki, stepWalk } from "./physics";
import { stepBlackout, tickStats } from "./stats";
import { stepDrive, tickDrive } from "./vehicle";
import { stepBrawl } from "./brawl";
import { tickCarry } from "./carry";
import { tickCrime } from "./crime";
import { tickParty } from "./party";
import { stepIce, tickIce } from "./ice";
import { stepPee, peeWalk } from "./pee"; // (pee) peeWalk: bursting wobble
import { tickShotSki } from "./shotski"; // (shotski)
import { tickXc } from "./xc"; // (xc) cross-country skiing
import { XC_ENABLED } from "../flags";
import { stepLiftDrop } from "./liftExit"; // (liftexit)
import { tickCoat } from "./coat"; // (coat) narikka: cold without the jacket, sweat with it
import { progressAfter, progressBefore } from "./progress"; // (profiles) skills / rewards
import { stepSit } from "./sit"; // (sit) outdoor benches / chairs
import { tickClimb } from "./climb"; // (climb)
import { CLIMB_ENABLED } from "../flags";
import { tickThings } from "../things/sim"; // (things)
import { THINGS_ENABLED } from "../flags";
import type { Command, SimInput, SimState, SimWorld } from "./types";

export * from "./types";
export { newState, serialize, deserialize, clockString, day, hourOfDay, TICK } from "./state";
export { ITEMS, venueMenu } from "./items";
export { BLACKOUT_FADE, BLACKOUT_TOTAL } from "./stats";
export { bladderOf, canPee, PEE_SHOW, PEE_URGENT, PEE_DUR, PEE_BURST, peeReach, peeRecord, tempC } from "./pee"; // (pee)
export { carryOf, reachable, groundLabel, drinkName, SIPS, type CarryState, type GroundItem } from "./carry";
export { partyOf, sweet, type PartyState } from "./party";
export { iceOf, SWIM_LIMIT, type IceState } from "./ice";
export { POLICE_HEAT, type BrawlState, type SwingKind } from "./brawl";
export { crimeOf, heldWeapon, spawnTaken, type CrimeState, type CrimeCommand, type PoliceChoice } from "./crime";
export { onXc, xcOf, XT, fmtTime, type XcState } from "./xc"; // (xc)
export { coatOf, jacketOff, COAT_FEE, type CoatState } from "./coat"; // (coat)

/** Advance one fixed step (dt = TICK). Commands are applied first. */
export function step(s: SimState, input: SimInput, commands: Command[], w: SimWorld, dt: number): void {
  const prog = progressBefore(s); // (profiles)
  for (const c of commands) applyCommand(s, c, w);
  const p = s.player;
  stepJumpCharge(s, input, dt);
  const sub = p.mode === "lift" && p.fastForward ? 5 : 1;
  for (let i = 0; i < sub; i++) {
    const stunned = stepBrawl(s, w, dt); // brawls: swings, knockdowns, heat, putka
    const swimming = stepIce(s, input, w, dt); // in a hole in the lake ice (sim/ice.ts)
    const peeing = stepPee(s, input, dt); // (pee) bladder; standing still while going (sim/pee.ts)
    if (s.blackout) stepBlackout(s, w, dt);
    else if (!stunned && !swimming && !stepLiftDrop(s, w, dt)) {
      // (liftexit) mid-air off a lift: sim/liftExit.ts
      switch (p.mode) {
        case "walk":
          if (stepSit(s, input, w)) break; // (sit) seated on a bench / chair: pinned to it
          stepWalk(s, peeing ? PEE_STILL : peeWalk(s, input), w, dt); // (pee)
          break;
        case "ski":
          stepSki(s, input, w, dt);
          break;
        case "lift":
          stepLift(s, w, dt);
          break;
        case "crashed":
          stepCrashed(s, w, dt);
          break;
        case "inside":
          stepInside(s, input, w, dt);
          break;
        case "drive":
          stepDrive(s, input, w, dt);
          break;
      }
    }
    tickStats(s, w, dt);
    tickDrive(s, input, w, dt);
    if (CLIMB_ENABLED) tickClimb(s, w, dt); // (climb) ride along on a moving top / thrown off
    tickCarry(s, w, dt);
    tickCrime(s, dt);
    tickParty(s, w, dt);
    tickIce(s, input, w, dt);
    tickShotSki(s, input, w, dt); // (shotski) after movement: holds the row at the ski
    if (XC_ENABLED) tickXc(s, w, dt); // (xc) XC stamina / sweat, course timer (feature flag)
    tickCoat(s, w, dt); // (coat)
    if (THINGS_ENABLED) tickThings(s, w, dt); // (things) warmth from fires / hot tubs / hand warmers (src/things/sim.ts)
    // No cold, no tiredness: keep it fun. (The fields stay for old saves and code that reads them.)
    s.stats.energy = 100;
    s.stats.warmth = 100;
    if (p.butt && p.mode !== "ski") p.butt = false;
    if (p.bench && p.mode !== "walk") p.bench = null; // (sit)
    if (p.mode !== "walk" && p.mode !== "crashed" && (p.clm || p.perch)) p.clm = p.perch = null; // (climb)
    if (p.mode === "crashed" && p.clm) p.clm = null; // (climb)
  }
  p.jumpGo = undefined;
  progressAfter(s, prog, commands, dt); // (profiles) skills level with use, small capped bonuses
  if (s.interior && p.mode !== "inside") s.interior = null; // blackouts / teleports drop you outside
  // safety net: a NaN anywhere (bad impulse, divide by zero) would black out the camera for good
  let lastGood = LAST_GOOD.get(s);
  if (!lastGood) LAST_GOOD.set(s, (lastGood = { x: p.x, y: p.y, z: p.z, yaw: p.yaw }));
  if (!Number.isFinite(p.x + p.y + p.z + p.vx + p.vy + p.vz + p.yaw)) {
    console.warn("[sim] non-finite player state, restored", p.mode, JSON.stringify({ x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, yaw: p.yaw }));
    p.x = lastGood.x;
    p.y = lastGood.y;
    p.z = lastGood.z;
    p.yaw = lastGood.yaw;
    p.vx = p.vy = p.vz = 0;
    if (!Number.isFinite(p.speed)) p.speed = 0;
  } else {
    lastGood.x = p.x;
    lastGood.y = p.y;
    lastGood.z = p.z;
    lastGood.yaw = p.yaw;
  }
}

/** (pee) no movement input while peeing */
const PEE_STILL: SimInput = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };

/** last finite player pose per sim state (the intro runs its own SimState) */
const LAST_GOOD = new WeakMap<SimState, { x: number; y: number; z: number; yaw: number }>();
