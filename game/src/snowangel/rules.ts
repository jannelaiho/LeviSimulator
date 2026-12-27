import * as THREE from "three";
import { snowSoftness } from "../fx/snowDepth";
import { season } from "../season";
import { type Equipped, inHand } from "../sim/equipped";
import type { SimState } from "../sim/types";
import type { World } from "../types";

export const ANGEL_QID = "snowangel";
/** Snow this soft is deep and untrodden: yards, paths, pistes and the lake's ice are all firmer. */
export const DEEP_SNOW = 0.8;
const FLAT = 0.94;
const SNOWY = 0.6;
const BODY_R = 0.3;
const ALONG_BODY = [0.5, 1.0, 1.5];
const WINGS_M = 0.7;
const WINGS_AT = 1.3;

const HAND: Equipped = { kind: "empty", id: null };
const N = new THREE.Vector3();
const AT = new THREE.Vector3();

/** Whether the snow where somebody lies back from x, z is deep: under the body and under both wings. */
export function deepSnow(x: number, z: number, yaw: number): boolean {
  const hx = Math.sin(yaw);
  const hz = Math.cos(yaw);
  for (const m of ALONG_BODY) if (snowSoftness(x + hx * m, z + hz * m) < DEEP_SNOW) return false;
  const wx = x + hx * WINGS_AT;
  const wz = z + hz * WINGS_AT;
  return snowSoftness(wx - hz * WINGS_M, wz + hx * WINGS_M) >= DEEP_SNOW && snowSoftness(wx + hz * WINGS_M, wz - hx * WINGS_M) >= DEEP_SNOW;
}

/** Why nobody can make a snow angel here and now, in a few words, or null. */
export function whyNot(s: SimState, world: World): string | null {
  const p = s.player;
  if (s.interior) return "outdoors only";
  if (s.blackout || (s.brawl?.downT ?? 0) > 0 || s.brawl?.swing) return "not right now";
  if (p.mode !== "walk" || !p.grounded || p.bench || p.butt || p.pee) return "on your own two feet first";
  if (inHand(s, null, HAND).kind !== "empty") return "empty your hands first";
  if (season().snowCover < SNOWY) return "no snow for it";
  if (!deepSnow(p.x, p.z, p.yaw)) return "find deep, untouched snow";
  if (world.normalAt(p.x, p.z, N).y < FLAT) return "too steep here";
  const hx = Math.sin(p.yaw);
  const hz = Math.cos(p.yaw);
  for (const m of ALONG_BODY) {
    AT.set(p.x + hx * m, p.y, p.z + hz * m);
    if (world.collide(AT, BODY_R, p.y)) return "no room behind you";
  }
  return null;
}

export const SHALLOW_M = 0.1;
export const DEEP_M = 0.2;
const CM = 100;
const MRAD = 1000;
const PERCENT = 100;
const TURN = 2 * Math.PI;

export interface DoneAngel {
  x: number;
  z: number;
  yaw: number;
  /** how much of the shape shows, as `pressedAt` counts it */
  pressed: number;
  depth: number;
}

/** What friends are told when somebody gets up: whole numbers, as the server rounds them anyway. */
export const doneData = (a: DoneAngel): number[] => [
  Math.round(a.x * CM),
  Math.round(a.z * CM),
  Math.round(a.yaw * MRAD),
  Math.round(a.pressed * PERCENT),
  Math.round(a.depth * CM),
];

/** A friend's finished angel, or null for a message that does not describe one lying in deep snow. */
export function readDone(data: readonly unknown[]): DoneAngel | null {
  if (data.length < 5) return null;
  for (let i = 0; i < 5; i++) if (typeof data[i] !== "number" || !Number.isFinite(data[i])) return null;
  const [xCm, zCm, yawMrad, percent, depthCm] = data as number[];
  const yaw = yawMrad / MRAD;
  if (percent <= 0 || percent > PERCENT || Math.abs(yaw) > 2 * TURN) return null;
  const x = xCm / CM;
  const z = zCm / CM;
  if (!deepSnow(x, z, yaw)) return null;
  return { x, z, yaw, pressed: percent / PERCENT, depth: Math.min(DEEP_M, Math.max(SHALLOW_M, depthCm / CM)) };
}
