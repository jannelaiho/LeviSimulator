import { type InteractionSpot, spotStand } from "../world/spots";

export const STEP_PAY = 15;
export const FINISH_PAY = 40;
export const RUN_M = 150;

export type StepId = "gear" | "lift" | "run" | "snap" | "drink";
export type SpotKey = "rental" | "lift" | "bar" | null;

export interface Step {
  id: StepId;
  name: string;
  text: string;
  spot: SpotKey;
}

export const STEPS: readonly Step[] = [
  { id: "gear", name: "Skis and a lift pass", text: "Rent skis and buy a lift pass at the Ski Rental or a SkiBuddy hut.", spot: "rental" },
  { id: "lift", name: "Ride a lift", text: "Take any lift up the hill.", spot: "lift" },
  { id: "run", name: "First run", text: "Ski down a piste.", spot: null },
  { id: "snap", name: "Post a snap", text: "Take a photo and post it on Frostagram from the phone.", spot: null },
  { id: "drink", name: "Après", text: "Have a drink at a bar.", spot: "bar" },
];

export interface ArrivalState {
  v: 1;
  done: StepId[];
  off?: boolean;
  fin?: boolean;
  d0: number;
  k0: number;
}

export interface Probe {
  hasSkis: boolean;
  hasPass: boolean;
  mode: string;
  distance: number;
  drinks: number;
}

/** where to stand to board the nearest lift: the queue end of the station, not the drive wheel the lift line starts from */
export function liftSpotNear(spots: readonly InteractionSpot[], p: { x: number; z: number }): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null;
  let bd = Infinity;
  for (const sp of spots) {
    const at = spotStand(sp);
    const d = Math.hypot(at.x - p.x, at.z - p.z);
    if (d < bd) (bd = d), (best = { x: at.x, z: at.z });
  }
  return best;
}

export const isNewCharacter = (p: Probe): boolean => !p.hasSkis && !p.hasPass && p.distance === 0 && p.drinks === 0;

export function begin(p: Probe): ArrivalState {
  return { v: 1, done: [], off: isNewCharacter(p) ? undefined : true, d0: p.distance, k0: p.drinks };
}

/** a player who leaves the steps alone gets the surprises after this long all the same */
export const QUIET_S = 25 * 60;

export const isQuiet = (firstDay: boolean, playedS: number): boolean => firstDay && playedS < QUIET_S;

export const isOn = (a: ArrivalState): boolean => !a.off && !a.fin;

export function reached(a: ArrivalState, p: Probe): StepId[] {
  const out: StepId[] = [];
  const todo = (id: StepId) => !a.done.includes(id);
  if (todo("gear") && p.hasSkis && p.hasPass) out.push("gear");
  if (todo("lift") && p.mode === "lift") out.push("lift");
  if (todo("run") && p.hasSkis && p.distance - a.d0 >= RUN_M) out.push("run");
  if (todo("drink") && p.drinks - a.k0 >= 1) out.push("drink");
  return out;
}

export function current(a: ArrivalState): Step | null {
  return STEPS.find((s) => !a.done.includes(s.id)) ?? null;
}

export function complete(a: ArrivalState, id: StepId): boolean {
  if (a.done.includes(id)) return false;
  a.done.push(id);
  return true;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export interface PanelView {
  just: Step | null;
  finished: boolean;
  marked: boolean;
  checkin?: boolean;
  checkinFirst?: boolean;
  /** the clock time a storm lets the lifts run again */
  liftsBack?: string;
  /** no pointer to press them with */
  noButtons?: boolean;
}

export const CHECKIN = {
  name: "Check in",
  text: "Ski down to your hotel in the village and check in at reception.",
  atDoor: "Check in at reception in your hotel.",
} as const;

export const stormText = (back: string): string => `A storm has stopped the lifts. They run again at ${back}.`;

export function renderPanel(a: ArrivalState, v: PanelView): string {
  const n = a.done.length;
  const head = `<div class="qt-h">Arrival day <span>${n} / ${STEPS.length}</span>${v.noButtons ? "" : `<span class="qt-x" data-a="skip" title="Skip the arrival steps">skip</span>`}</div>`;
  if (v.finished) return `${head}<div class="qt-t">All set</div><div class="qt-s">+€${FINISH_PAY}. Today's goals are on the card.</div>`;
  if (v.just) return `${head}<div class="qt-t">${esc(v.just.name)}</div><div class="qt-p">Done · +€${STEP_PAY}</div>`;
  const c = current(a);
  if (!c) return "";
  if (v.checkin && (c.id !== "gear" || v.checkinFirst))
    return `${head}<div class="qt-t">${CHECKIN.name}</div><div class="qt-s">${v.checkinFirst ? CHECKIN.atDoor : CHECKIN.text}</div>`;
  const where = c.spot && !v.noButtons ? `<div class="qt-w" data-a="mark">${v.marked ? "Clear marker" : "Show on map"}</div>` : "";
  const text = c.id === "lift" && v.liftsBack ? stormText(v.liftsBack) : c.text;
  return `${head}<div class="qt-t">${esc(c.name)}</div><div class="qt-s">${esc(text)}</div>${where}`;
}
