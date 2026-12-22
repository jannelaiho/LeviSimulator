import type { SimState } from "../../sim/types";
import type { Pt } from "../../types";
import type { Places } from "../places";

// biome-ignore lint/suspicious/noEmptyInterface: each kind file adds its key by declaration merging
export interface RegisteredKinds {}
export type RegisteredKind = keyof RegisteredKinds & string;

export const HERD_REACH = 45;

export interface PlanCtx {
  day: number;
  P: Places;
  storm: [number, number] | null;
  rnd: (kind: string, salt?: number) => number;
  has: (...kinds: string[]) => boolean;
  add: (
    kind: RegisteredKind,
    icon: string,
    title: string,
    place: string,
    blurb: string,
    at: Pt,
    h0: number,
    h1: number,
    lead?: number,
    surprise?: boolean,
  ) => void;
}

export interface KindAlert {
  title: string;
  text: string;
  at: boolean;
  only?: (s: SimState) => boolean;
  /** about the player's own errand: told also during the arrival steps */
  own?: boolean;
}

export interface KindDef {
  kind: RegisteredKind;
  hash: number;
  destination?: boolean;
  inToday?: boolean;
  hideBeaconWhenDone?: boolean;
  alert?: KindAlert;
  pos?: (P: Places, h: { x: number; z: number; start: number; end: number }, now: number, out: number[]) => number[];
  plan: (ctx: PlanCtx) => void;
}

const defs = new Map<string, KindDef>();

export function registerKind(def: KindDef): void {
  for (const d of defs.values())
    if (d.hash === def.hash && d.kind !== def.kind) throw new Error(`happening kinds ${d.kind} and ${def.kind} share hash ${def.hash}`);
  defs.set(def.kind, def);
}

export const kindDef = (kind: string): KindDef | undefined => defs.get(kind);

export const registeredKinds = (): KindDef[] => [...defs.values()].sort((a, b) => a.hash - b.hash);
