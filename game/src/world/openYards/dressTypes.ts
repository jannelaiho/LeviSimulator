import type * as THREE from "three";
import type { Proto } from "../mesh";
import type { GlowMap } from "../lights";
import type { TakeableKind } from "../props";
import type { WorldFeatures } from "../../types";
import type { KeepClear } from "../keepClear";
import type { KnockKind } from "../props";
import type { DoorInfo } from "../town";
import type { WorldQueries } from "../queries";

export interface YardKit {
  hf: { heightAt(x: number, z: number): number; half: number };
  f: WorldFeatures;
  q: WorldQueries;
  doors: DoorInfo[];
  occ: { hit(x: number, z: number, r: number): boolean; add(x: number, z: number, r: number): void };
  avoid: number[];
  glow: Pick<GlowMap, "add">;
  chimneys: number[];
  lamps: readonly number[];
  balconies: readonly number[];
  afterDressing(settle: () => void): void;
  fitCar(halfLength: number): void;
  /** What is put down until this is called with false keeps its number, but is neither drawn nor in reach. */
  leaveOut(on: boolean): void;
  parkingBays: { x: number; z: number; dx: number; dz: number; nx: number; nz: number }[];
  square: [number, number];
  put(
    p: Proto,
    x: number,
    z: number,
    yaw: number,
    o?: { paint?: THREE.Color; s?: number; dy?: number; layer?: "near" | "far" | "bank" | "glow" | "candle" },
  ): void;
  sign(name: string, w: number, h: number, x: number, z: number, y: number, yaw: number): void;
  kBegin(x: number, z: number): void;
  kEnd(kind: KnockKind, r: number, yaw?: number, hw?: number): void;
  takeable(kind: TakeableKind, obstacle: boolean): void;
  takeRack(): void;
  /** Makes the box put up last as wide as a ski rack, once everything is numbered. */
  widenRack(): void;
  heaterPost(x: number, z: number, yaw: number): void;
  fire(x: number, z: number, seed: number): void;
  lights(a: THREE.Vector3, b: THREE.Vector3, warm: boolean): void;
  count(name: string, n?: number): void;
  P: {
    bench: Proto;
    benchFur: Proto;
    bin: Proto;
    molok: Proto;
    bikeRack: Proto;
    skiRack: Proto[];
    kickSled: Proto;
    sledge: Proto;
    snowman: Proto[];
    snowPile: Proto;
    car(kind: "car" | "van" | "pickup", paint: THREE.Color): Proto;
  };
  cars: { colors: string[]; styleW: number[]; styleWHotel: number[]; rental: string[]; padDeck: number };
  keepOut: number[];
  keep: KeepClear;
}
