import { sitForward, sitOn } from "../interiors/life";
import type { Seat } from "../interiors/layoutTypes";
import { newPose, type Look } from "../npc/rig";
import { benchPose } from "../player/sit";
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
