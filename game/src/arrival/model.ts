/**
 * Arrival day: the five first steps for a brand-new character, worked out from plain inputs so it can be tested
 * without a browser. arrival.feature.ts reads the sim state, feeds it in and draws the little panel.
 */
export const STEP_PAY = 15;
export const FINISH_PAY = 40;
/** metres of downhill skiing that count as a first run */
export const RUN_M = 150;

export type StepId = "gear" | "lift" | "run" | "snap" | "drink";
export type SpotKey = "rental" | "lift" | "bar" | null;

export interface Step {
  id: StepId;
  name: string;
  /** one short line: what to do, with no key names so it reads the same on a phone */
  text: string;
  spot: SpotKey;
}

export const STEPS: readonly Step[] = [
  { id: "gear", name: "Skis and a lift pass", text: "Rent skis and buy a lift pass at the Ski Rental.", spot: "rental" },
  { id: "lift", name: "Ride a lift", text: "Take any chairlift up the hill.", spot: "lift" },
  { id: "run", name: "First run", text: "Ski down a piste.", spot: null },
  { id: "snap", name: "Post a snap", text: "Take a photo and post it on Frostagram from the phone.", spot: null },
  { id: "drink", name: "Après", text: "Have a drink at a bar.", spot: "bar" },
];

/** lives in the saved trip as `arrival`; absent on saves made before this existed */
export interface ArrivalState {
  v: 1;
  done: StepId[];
  /** not a new character, or skipped: nothing shows and nothing pays */
  off?: boolean;
  /** the finish was paid */
  fin?: boolean;
  /** distance skied and drinks had when it began, so the steps count from the arrival */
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

/** a character with no skis, no pass and nothing skied or drunk yet */
export const isNewCharacter = (p: Probe): boolean => !p.hasSkis && !p.hasPass && p.distance === 0 && p.drinks === 0;

export function begin(p: Probe): ArrivalState {
  return { v: 1, done: [], off: isNewCharacter(p) ? undefined : true, d0: p.distance, k0: p.drinks };
}

export const isOn = (a: ArrivalState): boolean => !a.off && !a.fin;

/** the steps this frame's state completes that are not yet counted (order of STEPS). `snap` comes from the feed, not here. */
export function reached(a: ArrivalState, p: Probe): StepId[] {
  const out: StepId[] = [];
  const todo = (id: StepId) => !a.done.includes(id);
  if (todo("gear") && p.hasSkis && p.hasPass) out.push("gear");
  if (todo("lift") && p.mode === "lift") out.push("lift");
  if (todo("run") && p.hasSkis && p.distance - a.d0 >= RUN_M) out.push("run");
  if (todo("drink") && p.drinks - a.k0 >= 1) out.push("drink");
  return out;
}

/** the first step not done: what the panel shows */
export function current(a: ArrivalState): Step | null {
  return STEPS.find((s) => !a.done.includes(s.id)) ?? null;
}

/** mark a step done; true when it was new */
export function complete(a: ArrivalState, id: StepId): boolean {
  if (a.done.includes(id)) return false;
  a.done.push(id);
  return true;
}

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export interface PanelView {
  /** a step was just finished: show it for a moment */
  just: Step | null;
  finished: boolean;
  marked: boolean;
  /** a helicopter arrival's hotel check-in is still ahead: it is the next task once the gear is sorted */
  checkin?: boolean;
  /** the player is at the hotel already (bus or taxi), so check-in comes before the gear */
  checkinFirst?: boolean;
}

export const CHECKIN = {
  name: "Check in",
  text: "Ski down to your hotel in the village and check in at reception.",
  atDoor: "Check in at reception in your hotel.",
} as const;

/** Markup for the panel; `data-a` marks the clickable bits. */
export function renderPanel(a: ArrivalState, v: PanelView): string {
  const n = a.done.length;
  const head = `<div class="qt-h">Arrival day <span>${n} / ${STEPS.length}</span><span class="qt-x" data-a="skip" title="Skip the arrival steps">skip</span></div>`;
  if (v.finished) return `${head}<div class="qt-t">All set</div><div class="qt-s">+€${FINISH_PAY}. Today's goals are on the card.</div>`;
  if (v.just) return `${head}<div class="qt-t">${esc(v.just.name)}</div><div class="qt-p">Done · +€${STEP_PAY}</div>`;
  const c = current(a);
  if (!c) return "";
  if (v.checkin && (c.id !== "gear" || v.checkinFirst))
    return `${head}<div class="qt-t">${CHECKIN.name}</div><div class="qt-s">${v.checkinFirst ? CHECKIN.atDoor : CHECKIN.text}</div>`;
  const where = c.spot ? `<div class="qt-w" data-a="mark">${v.marked ? "Clear marker" : "Show on map"}</div>` : "";
  return `${head}<div class="qt-t">${esc(c.name)}</div><div class="qt-s">${esc(c.text)}</div>${where}`;
}
