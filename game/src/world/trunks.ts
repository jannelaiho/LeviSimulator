import { liftTowers } from "./lifts";
import { forestRegistry } from "./trees";

let at = { x: 0, z: 0 },
  room = 0,
  hit = false;
const outOf = (tx: number, tz: number, tr: number): void => {
  const dx = at.x - tx,
    dz = at.z - tz,
    min = room + tr;
  const d2 = dx * dx + dz * dz;
  if (d2 >= min * min || d2 < 1e-6) return;
  const k = min / Math.sqrt(d2);
  at.x = tx + dx * k;
  at.z = tz + dz * k;
  hit = true;
};

/** Moves a circle out of tree trunks and lift pylons, which `World.collide` does not know. */
export const inTree = (pos: { x: number; z: number }, r: number): boolean => {
  at = pos;
  room = r;
  hit = false;
  forestRegistry.current?.eachTrunk(pos.x, pos.z, r, outOf);
  for (let i = 0; i < liftTowers.length; i += 3)
    if (Math.abs(liftTowers[i] - pos.x) < 4 && Math.abs(liftTowers[i + 1] - pos.z) < 4) outOf(liftTowers[i], liftTowers[i + 1], liftTowers[i + 2]);
  return hit;
};

const TREE_TIP = 0.9;
let feet = 0;
let groundAt: (x: number, z: number) => number;
const lowerThanTree = (tx: number, tz: number, tr: number, h: number): void => {
  if (feet < groundAt(tx, tz) + h * TREE_TIP) outOf(tx, tz, tr);
};
/** Moves a circle whose underside is at height y out of the trees that reach up to it. */
export const inTreeAt = (pos: { x: number; z: number }, r: number, y: number, ground: (x: number, z: number) => number): boolean => {
  at = pos;
  room = r;
  hit = false;
  feet = y;
  groundAt = ground;
  forestRegistry.current?.eachTrunk(pos.x, pos.z, r, lowerThanTree);
  return hit;
};
