import { ROTOR_R } from "./model";
import { findSite, type Probes, type Site } from "./site";

/** metres between two helicopters' centres below which their rotors touch */
const CLEAR_M = ROTOR_R * 2;
/** metres above the pad at which another helicopter's skids are over the parked one's rotor */
const CLEAR_ABOVE_M = 4;

/** metres from the pad within which helicopters are kept apart */
const STAND_MAX_M = 60;
/** a stand needs only its rotor clear, which keeps it close to the pad */
const STAND_FIT = { radius: ROTOR_R, room: 0, step: 3, maxR: STAND_MAX_M };
/** seconds one left standing puts up with a pilot in its place: longer than one who boards beside it is drawn gliding across, and than a passenger takes to notice the pilot got out */
export const CROWD_S = 1;

/** metres from its owner beyond which one left standing goes back to the pad */
export const HOME_M = 110;

export interface Spot3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const onPad = (pad: Spot3, h: Spot3): boolean => h.y - pad.y < CLEAR_ABOVE_M && Math.hypot(h.x - pad.x, h.z - pad.z) < CLEAR_M;

export const nearPad = (pad: Spot3 | null, h: Spot3): pad is Spot3 => !!pad && Math.hypot(h.x - pad.x, h.z - pad.z) <= STAND_MAX_M;

/** the owner's place outdoors, which the sim keeps while they are in a building; the camera is in the room's own coordinates then */
export const goesHome = (parked: Spot3, owner: Spot3): boolean => Math.hypot(owner.x - parked.x, owner.z - parked.z) > HOME_M;

/** the nearest level, open ground beside the pad where no other helicopter stands */
export const findStand = (pad: Spot3, p: Probes, occupied: (at: Spot3) => boolean): Site | null =>
  findSite(
    [pad.x, pad.z],
    {
      heightAt: p.heightAt,
      clear: (x, z, r) => Math.hypot(x - pad.x, z - pad.z) >= CLEAR_M && !occupied({ x, y: p.heightAt(x, z), z }) && p.clear(x, z, r),
    },
    STAND_FIT,
  );

/** once given up, the pad's own helicopter only comes back while the camera is too far away to see it appear */
export const padTaken = (was: boolean, occupied: boolean, cameraM: number, unseenM: number): boolean => occupied || (was && cameraM < unseenM);
