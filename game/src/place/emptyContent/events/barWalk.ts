import type { BarWalk, Troupe } from "../../../../../places/levi/content/events/barWalk";

const none = (): Troupe => ({
  n: 0,
  dwell: 0,
  pace: 1,
  back: new Float64Array(0),
  side: new Int8Array(0),
  ang: new Float64Array(0),
  ring: new Float64Array(0),
  tail: 0,
});

export const STAG = none();
export const ENTOURAGE = none();
// biome-ignore lint/plugin/no-unknown-cast: an empty stand-in; nothing reads the walls while the troupes have no members
const noWalls = null as unknown as BarWalk["walls"];
export const barWalk = (): BarWalk => ({ stops: [], legs: [], left: [], right: [], doors: [], walls: noWalls });
export const planExits = (): void => {};
export const exitTime = (): number => 0;
export const barExit = (): number => 0;
export const barFirst = (): number => 0;
export const barMember = (_B: BarWalk, _T: Troupe, _first: number, _t: number, _i: number, out: number[]): number[] => out;
