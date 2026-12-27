import { sitForward, sitOn } from "../interiors/life";
import type { Seat } from "../interiors/layoutTypes";
import { newPose, type Look } from "../npc/rig";
import { benchPose } from "../player/sit";
import type { SimState } from "../sim/types";
import { isHotTubSeat } from "../world/seats";
import type { Sitting } from "./clinks";

const POSE = newPose();

export function onRoomSeat(out: Sitting, seat: Seat | null, look: Look): boolean {
  if (!seat || seat.type === "bed") return false;
  sitOn(POSE, 0, 0, seat, true, look);
  const forward = sitForward(seat);
  out.x = seat.x - Math.sin(seat.yaw) * forward;
  out.y = seat.feet ?? 0;
  out.z = seat.z - Math.cos(seat.yaw) * forward;
  out.yaw = seat.yaw;
  out.crouch = POSE.crouch;
  out.pitch = POSE.torsoPitch;
  return true;
}

export function onBench(out: Sitting, x: number, y: number, z: number, yaw: number, h: number, scale: number): boolean {
  if (h <= 0) return false;
  benchPose(POSE, 0, 0, h, scale);
  out.x = x;
  out.y = y;
  out.z = z;
  out.yaw = yaw;
  out.crouch = POSE.crouch;
  out.pitch = POSE.torsoPitch;
  return true;
}

export interface SeatedFriend {
  cur: { x: number; y: number; z: number; yaw: number; interior?: string | null } | null | undefined;
  look: Look;
  benchSat: number;
}

export interface Seats {
  selfId(): number;
  look(): Look;
  settling(): boolean;
  roomSeat(s: SimState, id?: number): Seat | null;
  friend(id: number): SeatedFriend | undefined;
}

export function whereSeated(out: Sitting, id: number, s: SimState, from: Seats): boolean {
  if (id === from.selfId()) {
    const look = from.look();
    if (s.interior) return onRoomSeat(out, from.roomSeat(s), look);
    const b = s.player.bench;
    if (!b || isHotTubSeat(b.key) || from.settling()) return false;
    return onBench(out, b.x, s.player.y, b.z, b.yaw, b.h, look.scale);
  }
  const r = from.friend(id);
  const c = r?.cur;
  if (!r || !c) return false;
  if (c.interior) return onRoomSeat(out, from.roomSeat(s, id), r.look);
  return onBench(out, c.x, c.y, c.z, c.yaw, r.benchSat, r.look.scale);
}
