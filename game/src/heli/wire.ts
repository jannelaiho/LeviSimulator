/**
 * A player flying the helicopter, on the wire. They stay in mode "walk" (veh 0, outdoors, not grounded) and
 * WireState.vcol carries HELI_TAG = 0x200000 (bits 20..23 = 0010: never an XC code, so today's server passes it
 * through, and old clients ignore it and draw a player in the air). x / y / z / yaw are the pilot's seat:
 *
 *   bits 0..3   pitch, 4-bit two's complement x TILT_STEP rad (nose down negative)
 *   bits 4..7   roll, the same (right side down positive)
 *   bits 8..10  rotor speed 0..7 (/ 7 of full)
 *
 * No worker change.
 */
export const HELI_TAG = 0x200000;
export const HELI_TAG_MASK = 0xf00000;
/** radians per step of pitch and roll on the wire (seven steps cover the model's MAX_TILT) */
export const TILT_STEP = 0.05;

export interface HeliWire {
  pitch: number;
  roll: number;
  rpm: number;
}

const s4 = (v: number): number => (v & 8 ? v - 16 : v);
const q4 = (rad: number): number => Math.max(-7, Math.min(7, Math.round(rad / TILT_STEP))) & 15;

export const heliToWire = (pitch: number, roll: number, rpm: number): number =>
  HELI_TAG | q4(pitch) | (q4(roll) << 4) | (Math.max(0, Math.min(7, Math.round(rpm * 7))) << 8);

/** the decoded code, written into `out`; false when `v` is not a helicopter code. Allocates nothing. */
export function heliFromWire(v: number, out: HeliWire): boolean {
  if ((v & HELI_TAG_MASK) !== HELI_TAG) return false;
  out.pitch = s4(v & 15) * TILT_STEP;
  out.roll = s4((v >> 4) & 15) * TILT_STEP;
  out.rpm = ((v >> 8) & 7) / 7;
  return true;
}
