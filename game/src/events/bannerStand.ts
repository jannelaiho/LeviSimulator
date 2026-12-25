import { bannerHalf, type BannerUse } from "./banner";
import type { Places } from "./places";
import { RACE_HALT_M } from "./raceRun";

/** Where a banner hangs: its middle, and the way those who pass under it travel. */
export interface BannerStand {
  use: BannerUse;
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/** Metres short of the field's far end where the finish hangs: every sleigh halts wholly past it. */
const RACE_FINISH_M = RACE_HALT_M + 4;
/** Metres past the lip, where every jumper has landed. */
const AIR_BANNER_M = 48;

const raceStand = ({ a, b }: Places["field"], short: number): BannerStand => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const dx = (b[0] - a[0]) / len,
    dz = (b[1] - a[1]) / len;
  const s = short ? len - short : 0;
  return { use: "race", x: a[0] + dx * s, z: a[1] + dz * s, dx, dz };
};

export function slalomStand({ path, finish }: Places["slalom"]): BannerStand {
  const [, , dx, dz] = path.at(path.total - 2);
  return { use: "slalom", x: finish[0], z: finish[1], dx, dz };
}

/** Players go straight on from the kicker while the piste bends away under the other riders: the banner hangs between the two ways. */
export function airStand({ path, s, lip, dir }: Places["kicker"]): BannerStand {
  const [dx, dz] = dir;
  const [px, pz] = path.at(s + AIR_BANNER_M);
  const side = (dx * (pz - lip[1]) - dz * (px - lip[0])) / 2;
  return { use: "air", x: lip[0] + dx * AIR_BANNER_M - dz * side, z: lip[1] + dz * AIR_BANNER_M + dx * side, dx, dz };
}

export const raceStands = (field: Places["field"]): BannerStand[] => [raceStand(field, 0), raceStand(field, RACE_FINISH_M)];

/** The height a banner stands at: that of the higher ground under its two posts and middle, as the posts reach down to the lower. */
export function standHeight({ use, x, z, dx, dz }: BannerStand, heightAt: (x: number, z: number) => number): number {
  const half = bannerHalf(use);
  return Math.max(heightAt(x, z), heightAt(x - dz * half, z + dx * half), heightAt(x + dz * half, z - dx * half));
}

/** The turn that puts a banner's width across the way. */
export const standYaw = ({ dx, dz }: BannerStand): number => Math.atan2(-dx, -dz);
