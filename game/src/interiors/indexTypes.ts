import type { Look } from "../npc/rig";

export interface RemoteLike {
  id: number;
  nick: string;
  look: Look;
  cur: { x: number; y: number; z: number; yaw: number; speed: number; intox: number; flags: number; interior: string } | null;
}
