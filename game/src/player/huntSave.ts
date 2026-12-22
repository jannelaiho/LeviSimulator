import type { SimState } from "../sim/types";

export interface HuntSave {
  card: boolean;
  permitDay: number;
  mooseDay: number;
  meat: number;
  pelts: number;
  kills: Record<string, number>;
}

const num = (v: unknown, or: number): number => (typeof v === "number" && Number.isFinite(v) ? v : or);
const count = (v: unknown): number => Math.max(0, Math.floor(num(v, 0)));

export function cleanHunt(raw: unknown): HuntSave {
  const o = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof HuntSave, unknown>>;
  const kills: Record<string, number> = {};
  if (o.kills && typeof o.kills === "object") for (const [k, v] of Object.entries(o.kills)) if (count(v)) kills[k] = count(v);
  return {
    card: o.card === true,
    permitDay: num(o.permitDay, -1),
    mooseDay: num(o.mooseDay, -1),
    meat: Math.max(0, num(o.meat, 0)),
    pelts: count(o.pelts),
    kills,
  };
}

export const cleanBait = (raw: unknown, max: number): number => Math.min(max, count(raw));

export function huntOf(s: SimState): HuntSave {
  return (s.hunt ??= cleanHunt(null));
}
