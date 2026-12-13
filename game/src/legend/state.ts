/**
 * Local Legend progress on the character: steps done per giver, the standing they add up to and the holiday title
 * that standing gives. Pure functions over SimState so the sim, the title ladder and unit tests can share them.
 * It does not toast, unlock wardrobe items or touch the scene; legend.feature.ts does that.
 */
import type { SimState } from "../sim";
import { GIVERS, type GiverId, type QuestDef } from "../quests/defs";
import { ARC_BY_GIVER, ARC_STEPS, ARCS, LOCALS, type Arc } from "./arcs";

/** Standing at which finales open and the title becomes Regular. */
export const REGULAR_STANDING = 3;
/** Standing at which the title becomes Local. */
export const LOCAL_STANDING = 10;

export interface LegendSave {
  v: 1;
  /** steps done per giver, 0 to ARC_STEPS; a giver missing here has not been credited yet */
  steps: Partial<Record<GiverId, number>>;
  /** venue id where staff prices apply, set when Jonna's favour is granted */
  bar?: string;
  /** cutscenes already played for this character (ids in src/cutscene/scenes.ts), so each plays once */
  seen?: string[];
  /** skiers towed down the fell to the base (src/rescue); each adds a point of standing up to HELP_CAP */
  help?: number;
}

/** Most standing the rescues add, so helping alone never reaches the Regular title. */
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

/** The holiday title for a standing; Legend of Levi needs every giver's arc done, not just a high standing. */
export function titleFor(standing: number, arcsDone: number): Title {
  if (arcsDone >= LOCALS.length) return TITLES.legend;
  if (standing >= LOCAL_STANDING) return TITLES.local;
  if (standing >= REGULAR_STANDING) return TITLES.regular;
  return TITLES.daytripper;
}

const validStep = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= ARC_STEPS;

/** Steps of an arc already earned by quests finished before the arc existed, taken in order. */
function retroCredit(arc: Arc, done: Record<string, number>): number {
  let n = 0;
  while (n < ARC_STEPS && arc.steps[n].quests.some((id) => done[id] !== undefined)) n++;
  return n;
}

/**
 * The character's legend progress, created on first use. An arc the save has no entry for (a new save, or an arc
 * added after the save was made) is credited once from the quests already finished.
 */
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

/** One more rescued skier; returns true while it still adds standing. */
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

/** The character's holiday title; the input the nameplate title ladder reads. */
export const titleOf = (s: SimState): Title => titleFor(standingOf(s), arcsDoneOf(s));

/** The arc whose open step this quest would complete, with that step's index. */
export function openStepFor(s: SimState, questId: string): { arc: Arc; step: number } | null {
  for (const arc of ARCS) {
    const step = stepOf(s, arc.giver);
    if (step < ARC_STEPS && arc.steps[step].quests.includes(questId)) return { arc, step };
  }
  return null;
}

/** A plain loop: the quest system asks about finales every frame for the givers' markers. */
function finaleArc(questId: string): Arc | null {
  for (const arc of ARCS) if (arc.steps[ARC_STEPS - 1].quests.includes(questId)) return arc;
  return null;
}

/** Whether a finale quest is offered: its arc's earlier steps are done and the player is a Regular. A finale stays open once played. */
export function finaleOpen(s: SimState, questId: string): boolean {
  const arc = finaleArc(questId);
  return !!arc && stepOf(s, arc.giver) >= ARC_STEPS - 1 && standingOf(s) >= REGULAR_STANDING;
}

export interface Advance {
  arc: Arc;
  /** steps now done in this arc */
  step: number;
  standing: number;
  before: Title;
  after: Title;
}

/** Records a finished quest against the arc step it completes, if any. */
export function advance(s: SimState, questId: string): Advance | null {
  const open = openStepFor(s, questId);
  if (!open) return null;
  if (open.step === ARC_STEPS - 1 && !finaleOpen(s, questId)) return null;
  const before = titleOf(s);
  legendOf(s).steps[open.arc.giver] = open.step + 1;
  return { arc: open.arc, step: open.step + 1, standing: standingOf(s), before, after: titleOf(s) };
}

const GATE_LINE = '"I could use help with something bigger. Once people round here know your face."';

/** What a giver says about their arc right now, or null when they have no arc. */
export function giverLine(s: SimState, giver: GiverId): string | null {
  const arc = ARC_BY_GIVER.get(giver);
  if (!arc) return null;
  const step = stepOf(s, giver);
  if (step >= ARC_STEPS) return arc.after;
  if (step === ARC_STEPS - 1 && standingOf(s) < REGULAR_STANDING) return GATE_LINE;
  return arc.steps[step].line;
}

/** The wheel tag for a quest that is the open step of its giver's arc. */
export function stepTag(s: SimState, def: QuestDef): string | null {
  const open = openStepFor(s, def.id);
  return open && open.arc.giver === def.giver ? `★ ${GIVERS[def.giver].name}'s story ${open.step + 1}/${ARC_STEPS}` : null;
}
