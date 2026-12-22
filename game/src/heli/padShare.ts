import { ROTOR_R } from "./model";

/** metres between two helicopters' centres below which their rotors touch */
const CLEAR_M = ROTOR_R * 2;
/** metres above the pad at which another helicopter's skids are over the parked one's rotor */
const CLEAR_ABOVE_M = 4;

export interface Spot3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const onPad = (pad: Spot3, h: Spot3): boolean => h.y - pad.y < CLEAR_ABOVE_M && Math.hypot(h.x - pad.x, h.z - pad.z) < CLEAR_M;

/** once given up, the pad's own helicopter only comes back while the camera is too far away to see it appear */
export const padTaken = (was: boolean, occupied: boolean, cameraM: number, unseenM: number): boolean => occupied || (was && cameraM < unseenM);
