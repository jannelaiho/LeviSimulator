import type { Look } from "../npc/rig";

export interface RemoteLike {
  id: number;
  nick: string;
  look: Look;
  talking?: boolean;
  muted?: boolean;
  cur: { x: number; y: number; z: number; yaw: number; speed: number; intox: number; flags: number; interior: string } | null;
  samples?: readonly { x: number; z: number; interior: string }[];
}
