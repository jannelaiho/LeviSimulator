/**
 * A player flying the helicopter, on the wire. They stay in mode "walk" (veh 0, outdoors, not grounded) and
 * WireState.vcol carries HELI_TAG = 0x200000 (bits 20..23 = 0010: never an XC code, so today's server passes it
 * through, and old clients ignore it and draw a player in the air). x / y / z / yaw are the pilot's seat:
 *
 *   bits 0..3   pitch, 4-bit two's complement x TILT_STEP rad (nose down negative)
 *   bits 4..7   roll, the same (right side down positive)
 *   bits 8..10  rotor speed 0..7 (/ 7 of full)
 *   bit  11     standing on its skids (passengers may get in and out); clients before it never set it
 *   bit  12     flips every second while flown: states are only sent when they change, and the server holds a dropped
 *               player's slot for 30 s without telling anyone, so this keeps a hovering pilot sending and lets a
 *               passenger tell a lost pilot from a still one
 *
 * A passenger (ride.feature.ts) is in mode "walk" too and sends PAX_TAG = 0x300000 (bits 20..23 = 0011, never bit 23):
 *
 *   bits 0..1   seat 0..PAX_SEATS - 1 (seats.ts)
 *   bits 8..19  the pilot's player id
 *
 * x / y / z are the seat. Old clients ignore the tag and draw a person in the air near the helicopter. No worker change.
 */
export const HELI_TAG = 0x200000;
export const HELI_TAG_MASK = 0xf00000;
/** radians per step of pitch and roll on the wire (seven steps cover the model's MAX_TILT) */
export const TILT_STEP = 0.05;
export const HELI_LANDED = 1 << 11;
export const HELI_BEAT = 1 << 12;
export const PAX_TAG = 0x300000;
/** seats behind the pilot */
export const PAX_SEATS = 3;

export interface HeliWire {
  pitch: number;
  roll: number;
  rpm: number;
  landed: boolean;
}

export interface PaxWire {
  pilot: number;
  seat: number;
}

const s4 = (v: number): number => (v & 8 ? v - 16 : v);
const q4 = (rad: number): number => Math.max(-7, Math.min(7, Math.round(rad / TILT_STEP))) & 15;

export const heliToWire = (pitch: number, roll: number, rpm: number, landed = false, beat = false): number =>
  HELI_TAG | q4(pitch) | (q4(roll) << 4) | (Math.max(0, Math.min(7, Math.round(rpm * 7))) << 8) | (landed ? HELI_LANDED : 0) | (beat ? HELI_BEAT : 0);

/** the decoded code, written into `out`; false when `v` is not a helicopter code. Allocates nothing. */
export function heliFromWire(v: number, out: HeliWire): boolean {
  if ((v & HELI_TAG_MASK) !== HELI_TAG) return false;
  out.pitch = s4(v & 15) * TILT_STEP;
  out.roll = s4((v >> 4) & 15) * TILT_STEP;
  out.rpm = ((v >> 8) & 7) / 7;
  out.landed = (v & HELI_LANDED) !== 0;
  return true;
}

export const paxToWire = (pilot: number, seat: number): number => PAX_TAG | (seat & 3) | ((pilot & 0xfff) << 8);

/** the decoded passenger code, written into `out`; false when `v` is not one. Allocates nothing. */
export function paxFromWire(v: number, out: PaxWire): boolean {
  if ((v & HELI_TAG_MASK) !== PAX_TAG || (v & 3) >= PAX_SEATS) return false;
  out.pilot = (v >> 8) & 0xfff;
  out.seat = v & 3;
  return true;
}
