import type { SimState } from "../sim";
import { GIVERS, type GiverId, type QuestDef } from "../quests/defs";
import { ARC_BY_GIVER, ARC_STEPS, ARCS, LOCALS, type Arc } from "./arcs";

export const REGULAR_STANDING = 3;
export const LOCAL_STANDING = 10;

export interface LegendSave {
  v: 1;
  steps: Partial<Record<GiverId, number>>;
  bar?: string;
  seen?: string[];
  help?: number;
}

export const HELP_CAP = 2;

type S = SimState & { legend?: LegendSave; quests?: { done?: Record<string, number> } };

export type TitleId = "daytripper" | "regular" | "local" | "legend";
export interface Title {
  id: TitleId;
  name: string;
}
export const TITLES: Readonly<Record<TitleId, Title>> = {
  daytripper: { id: "daytripper", name: "Day-tripper" },
  regular: { id: "regular", name: "Regular" },
  local: { id: "local", name: "Local" },
  legend: { id: "legend", name: "Legend of Levi" },
};

export function titleFor(standing: number, arcsDone: number): Title {
  if (arcsDone >= LOCALS.length) return TITLES.legend;
  if (standing >= LOCAL_STANDING) return TITLES.local;
  if (standing >= REGULAR_STANDING) return TITLES.regular;
  return TITLES.daytripper;
}

const validStep = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= ARC_STEPS;

function retroCredit(arc: Arc, done: Record<string, number>): number {
  let n = 0;
  while (n < ARC_STEPS && arc.steps[n].quests.some((id) => done[id] !== undefined)) n++;
  return n;
}

export function legendOf(s: SimState): LegendSave {
  const x = s as S;
  let l = x.legend;
  if (!l || l.v !== 1 || typeof l.steps !== "object" || l.steps === null) l = x.legend = { v: 1, steps: {} };
  const done = x.quests?.done ?? {};
  for (const arc of ARCS) {
    const n = l.steps[arc.giver];
    if (n === undefined || !validStep(n)) l.steps[arc.giver] = retroCredit(arc, done);
  }
  if (l.bar !== undefined && typeof l.bar !== "string") l.bar = undefined;
  if (l.help !== undefined) l.help = typeof l.help === "number" && Number.isInteger(l.help) && l.help >= 0 ? Math.min(l.help, HELP_CAP) : undefined;
  if (l.seen !== undefined && !(Array.isArray(l.seen) && l.seen.every((id) => typeof id === "string"))) l.seen = undefined;
  return l;
}

export const stepOf = (s: SimState, giver: GiverId): number => legendOf(s).steps[giver] ?? 0;

export function standingOf(s: SimState): number {
  const l = legendOf(s);
  let n = 0;
  for (const arc of ARCS) n += l.steps[arc.giver] ?? 0;
  return n + (l.help ?? 0);
}

export function addHelp(s: SimState): boolean {
  const l = legendOf(s);
  if ((l.help ?? 0) >= HELP_CAP) return false;
  l.help = (l.help ?? 0) + 1;
  return true;
}

export function arcsDoneOf(s: SimState): number {
  const l = legendOf(s);
  let n = 0;
  for (const arc of ARCS) if ((l.steps[arc.giver] ?? 0) >= ARC_STEPS) n++;
  return n;
}

export const titleOf = (s: SimState): Title => titleFor(standingOf(s), arcsDoneOf(s));

export function openStepFor(s: SimState, questId: string): { arc: Arc; step: number } | null {
  for (const arc of ARCS) {
    const step = stepOf(s, arc.giver);
    if (step < ARC_STEPS && arc.steps[step].quests.includes(questId)) return { arc, step };
  }
  return null;
}

function finaleArc(questId: string): Arc | null {
  for (const arc of ARCS) if (arc.steps[ARC_STEPS - 1].quests.includes(questId)) return arc;
  return null;
}

export function finaleOpen(s: SimState, questId: string): boolean {
  const arc = finaleArc(questId);
  return !!arc && stepOf(s, arc.giver) >= ARC_STEPS - 1 && standingOf(s) >= REGULAR_STANDING;
}

export interface Advance {
  arc: Arc;
  step: number;
  standing: number;
  before: Title;
  after: Title;
}

export function advance(s: SimState, questId: string): Advance | null {
  const open = openStepFor(s, questId);
  if (!open) return null;
  if (open.step === ARC_STEPS - 1 && !finaleOpen(s, questId)) return null;
  const before = titleOf(s);
  const done = (s as S).quests?.done ?? {};
  let step = open.step + 1;
  while (step < ARC_STEPS - 1 && open.arc.steps[step].quests.some((id) => done[id] !== undefined)) step++;
  legendOf(s).steps[open.arc.giver] = step;
  return { arc: open.arc, step, standing: standingOf(s), before, after: titleOf(s) };
}

const GATE_LINE = '"I could use help with something bigger. Once people round here know your face."';

export function giverLine(s: SimState, giver: GiverId): string | null {
  const arc = ARC_BY_GIVER.get(giver);
  if (!arc) return null;
  const step = stepOf(s, giver);
  if (step >= ARC_STEPS) return arc.after;
  if (step === ARC_STEPS - 1 && standingOf(s) < REGULAR_STANDING) return GATE_LINE;
  return arc.steps[step].line;
}

export function stepTag(s: SimState, def: QuestDef): string | null {
  const open = openStepFor(s, def.id);
  return open && open.arc.giver === def.giver ? `★ ${GIVERS[def.giver].name}'s story ${open.step + 1}/${ARC_STEPS}` : null;
}
