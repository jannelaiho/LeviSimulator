/**
 * Air tricks: flips (W front / S back) and spins (A / D) while airborne, on skis or on foot, and on skis grabs
 * (Space held in the air: the touch JUMP button is the same key).
 * Plain TS over SimState. The renderer reads p.trick.flip / p.trick.spin to rotate the avatar.
 *
 * A key held at take-off doesn't count until it's released once (so tucking off a lip doesn't
 * auto-flip you). Rotation builds up while the key is held; when released it keeps a little momentum
 * and, once it is near a clean landing angle, is gently pulled onto it. Rotation let go far from one carries on
 * where its momentum takes it; land on your back, head or side and you fall.
 */
import { TRICK_GRABS_ENABLED } from "../flags";
import { clamp, pick, rand, toast } from "./state";
import type { SimInput, SimState } from "./types";
import { onBoard } from "./board";

export interface TrickState {
  /** pitch rotation (radians, + = backwards) */
  flip: number;
  /** extra visual yaw (radians, + = left) */
  spin: number;
  fv: number;
  sv: number;
  /** keys must be released once after take-off before they rotate you */
  armF: boolean;
  armR: boolean;
  holdF?: number;
  holdR?: number;
  /** Space must be released once after take-off before it grabs (so the take-off's own jump key doesn't) */
  armG?: boolean;
  holdG?: number;
  /** seconds of the grab held so far this air (the renderer blends the grab pose in while `grabbing`) */
  grab?: number;
  grabbing?: boolean;
  grabKind?: GrabKind;
}

export type GrabKind = "mute" | "japan" | "safety" | "truck";
const GRAB_NAMES: Record<GrabKind, string> = { mute: "Mute grab", japan: "Japan grab", safety: "Safety grab", truck: "Truck driver" };
/** seconds Space is held in the air before the hands reach the skis */
export const GRAB_HOLD = 0.12;
/** a grab held at least this long (s) scores; one held from GRAB_TWEAK is "tweaked" */
export const GRAB_MIN = 0.3;
export const GRAB_TWEAK = 1.1;
/** seconds of air an air needs for its grab to score (a charged standing hop is about 1 s) */
export const GRAB_AIR = 1.2;

/** Seconds a key must be held in the air before it starts a flip / spin. */
const HOLD = 0.22;

const TAU = Math.PI * 2;
const FLIP_MAX = 8.2;
const SPIN_MAX = 9.5;
/** How far off a clean landing angle (rad) a let-go flip or spin is still pulled onto it. */
const SAVE_FLIP = 1.1;
const SAVE_SPIN = 0.9;

export function trickAir(s: SimState, inp: SimInput, dt: number, onSkis: boolean): void {
  const p = s.player;
  let t = p.trick;
  if (!t) t = p.trick = { flip: 0, spin: 0, fv: 0, sv: 0, armF: Math.abs(inp.forward) < 0.1, armR: Math.abs(inp.right) < 0.1 };
  if (!t.armF && Math.abs(inp.forward) < 0.1) t.armF = true;
  if (!t.armR && Math.abs(inp.right) < 0.1) t.armR = true;
  const drunk = s.stats.intox / 100;
  if (TRICK_GRABS_ENABLED && onSkis && !p.butt) grabAir(t, inp, dt, p);
  // both hands on the skis leave less to throw a rotation with
  const ctl = (onSkis ? 1 : 0.8) * (1 - drunk * 0.35) * (t.grabbing ? 0.65 : 1);
  t.holdF = t.armF && Math.abs(inp.forward) > 0.1 ? (t.holdF ?? 0) + dt : 0;
  t.holdR = t.armR && Math.abs(inp.right) > 0.1 ? (t.holdR ?? 0) + dt : 0;
  const f = t.holdF >= HOLD ? inp.forward : 0;
  const r = t.holdR >= HOLD ? inp.right : 0;
  const acc = 1 - Math.exp(-7 * dt);
  if (Math.abs(f) > 0.1) t.fv += (-Math.sign(f) * FLIP_MAX * ctl - t.fv) * acc;
  else t.fv *= Math.exp(-3.2 * dt);
  if (Math.abs(r) > 0.1) t.sv += (-Math.sign(r) * SPIN_MAX * ctl - t.sv) * acc;
  else t.sv *= Math.exp(-3.2 * dt);
  if (drunk > 0.4) t.fv += Math.sin(s.time * 3.7) * (drunk - 0.4) * 2 * dt;
  t.flip += t.fv * dt;
  t.spin += t.sv * dt;
  const pull = 1 - Math.exp(-5 * dt);
  const flipRes = Math.round(t.flip / TAU) * TAU - t.flip;
  const spinRes = Math.round(t.spin / Math.PI) * Math.PI - t.spin;
  // only a rotation already near a clean landing is saved; a half flip thrown and let go stays half a flip
  if (Math.abs(f) <= 0.1 && Math.abs(flipRes) < SAVE_FLIP) t.flip += flipRes * pull;
  if (Math.abs(r) <= 0.1 && Math.abs(spinRes) < SAVE_SPIN) t.spin += spinRes * pull;
}

function grabAir(t: TrickState, inp: SimInput, dt: number, p: SimState["player"]): void {
  // the same gate as the jump: Space taken by a menu, a wheel or a dodge is not a grab
  const held = !!(inp.jumpCharge && inp.jumpHeld);
  if (t.armG === undefined) t.armG = !held;
  else if (!t.armG && !held) t.armG = true;
  t.holdG = t.armG && held ? (t.holdG ?? 0) + dt : 0;
  const was = !!t.grabbing;
  t.grabbing = t.holdG >= GRAB_HOLD;
  if (!t.grabbing) return;
  if (!was) {
    const flipping = Math.abs(t.fv) > 2,
      spinning = Math.abs(t.sv) > 2;
    // a fresh grab in the same air keeps the name of the first one
    t.grabKind ??= flipping && spinning ? "truck" : spinning ? "japan" : flipping ? "safety" : "mute";
  }
  t.grab = (t.grab ?? 0) + dt;
  // a real grab owns the hold: no charged jump out of the landing. A brief press just before touchdown stays the
  // buffered jump it always was
  if (t.grab >= GRAB_MIN) p.jumpCharge = undefined;
}

export function trickLand(s: SimState, onSkis: boolean): string | null {
  const p = s.player;
  const t = p.trick;
  p.trick = null;
  if (!t) return null;
  if (t.grabbing && (t.grab ?? 0) >= GRAB_MIN)
    return onBoard(s)
      ? "You landed still holding your board. The board was not ready to land. YARD SALE!"
      : pick(s, [
          "You landed still holding your skis. Your skis were not ready to land. YARD SALE!",
          "Never stopped grabbing. Grabbed the snow with your face instead.",
        ]);
  const flipRes = t.flip - Math.round(t.flip / TAU) * TAU;
  const spinRes = t.spin - Math.round(t.spin / Math.PI) * Math.PI;
  const flips = Math.round(Math.abs(t.flip) / TAU);
  const halfSpins = Math.round(Math.abs(t.spin) / Math.PI);
  const tried = Math.abs(t.flip) > 1.2 || Math.abs(t.spin) > 1.2;
  // forgiving: only a landing about square on the back, the head or the side falls
  const flipTol = onSkis ? 1.5 : 1.8;
  const spinTol = onSkis ? 1.3 : 1.7;
  if (Math.abs(flipRes) > flipTol) {
    return flipRes * Math.sign(t.flip || 1) > 0
      ? pick(s, ["Over-rotated. You land on your back and keep going. YARD SALE!", "Too much flip. The mountain catches you with your face."])
      : pick(s, ["Under-rotated. You land on your head like a lawn dart.", "Half a flip short. The snow thanks you for the headbutt."]);
  }
  if (Math.abs(spinRes) > spinTol)
    return pick(s, ["You landed sideways. Skis and knees disagree. YARD SALE!", "Spin not finished. Neither are you, apparently."]);
  // a grab on a plain hop is too cheap to count: it scores only on an air long enough to show it off
  const grab = (t.grab ?? 0) >= GRAB_MIN && t.grabKind && p.airTime >= GRAB_AIR ? t.grab! : 0;
  if (!grab && (!tried || (flips === 0 && halfSpins === 0))) return null;

  const drunk = s.stats.intox / 100;
  const spun = tried && (flips > 0 || halfSpins > 0);
  const grabName = grab ? (grab >= GRAB_TWEAK ? `tweaked ${GRAB_NAMES[t.grabKind!].toLowerCase()}` : GRAB_NAMES[t.grabKind!]) : "";
  const name = spun
    ? `${trickName(flips, Math.sign(t.flip), halfSpins)}${grab ? ` with a ${grabName.toLowerCase()}` : ""}`
    : grabName.replace(/^./, (c) => c.toUpperCase());
  const grabFun = grab ? 3 + 2 * Math.min(grab, 2) : 0;
  const grabPts = grab ? 30 + Math.round(40 * Math.min(grab, 2)) : 0;
  const fun = ((spun ? flips * 7 + halfSpins * 2.5 + (flips && halfSpins ? 4 : 0) : 0) + grabFun) * (onSkis ? 1 : 0.7) * (1 + drunk);
  s.stats.fun += fun;
  if (halfSpins % 2 === 1 && onSkis) {
    p.vx *= 0.7;
    p.vz *= 0.7;
  }
  const base = spun ? flips * 70 + halfSpins * 25 + (flips && halfSpins ? 40 : 0) : 0;
  const sc = styleScore(s, Math.round((base + grabPts) * (onSkis ? 1 : 0.7) * (1 + drunk)));
  const cheer =
    drunk > 0.5
      ? pick(s, [
          " Nobody believes you were drunk. Everyone believes you were drunk.",
          " The terrace goes wild.",
          " Your liver files a complaint, your legs don't.",
        ])
      : rand(s) < 0.5
        ? pick(s, [" Clean!", " Stomped it!", " Send it!", " The lift line saw that."])
        : "";
  toast(s, `${name}!${cheer} +${Math.round(fun)} fun · ${sc}`, "good");
  s.stats.energy = clamp(s.stats.energy - 1, 0, 100);
  return null;
}

/**
 * Style points: every clean trick scores points; landing another within COMBO_WINDOW game minutes
 * (≈ real seconds) chains a combo with a growing multiplier. Any crash (s.record.crashes moves) breaks
 * the chain. Saved as an optional loose `style` field on SimState (old saves simply lack it).
 */
export interface StyleState {
  chain: number;
  combo: number;
  lastT: number;
  crashes: number;
  best: number;
  today: number;
  day: number;
}
const COMBO_WINDOW = 12;
type SS = SimState & { style?: StyleState };
export function styleOf(s: SimState): StyleState {
  const x = s as SS;
  return (x.style ??= { chain: 0, combo: 0, lastT: -1e9, crashes: s.record.crashes, best: 0, today: 0, day: -1 });
}
export function liveChain(s: SimState): number {
  const st = styleOf(s);
  return st.crashes === s.record.crashes && s.time - st.lastT <= COMBO_WINDOW ? st.chain : 0;
}
function styleScore(s: SimState, base: number): string {
  const st = styleOf(s);
  if (liveChain(s) <= 0) {
    st.chain = 0;
    st.combo = 0;
  }
  st.combo++;
  const mult = Math.min(4, 1 + 0.5 * (st.combo - 1));
  const pts = Math.round(base * mult);
  st.chain += pts;
  st.lastT = s.time;
  st.crashes = s.record.crashes;
  const d = Math.floor(s.time / 1440);
  if (st.day !== d) {
    st.day = d;
    st.today = 0;
  }
  st.today = Math.max(st.today, st.chain);
  const record = st.chain > st.best && st.best > 0 && st.combo > 1;
  st.best = Math.max(st.best, st.chain);
  return st.combo > 1 ? `${pts} pts ×${mult} · combo ${st.chain}${record ? " (personal best!)" : ""}` : `${pts} pts`;
}

function trickName(flips: number, dir: number, halfSpins: number): string {
  const deg = halfSpins * 180;
  const mult = flips === 2 ? "Double " : flips === 3 ? "Triple " : flips > 3 ? `${flips}× ` : "";
  if (flips && deg) return `${mult}${dir > 0 ? "Back" : "Front"} cork ${deg}`;
  if (flips) return `${mult}${dir > 0 ? "backflip" : "frontflip"}`.replace(/^./, (c) => c.toUpperCase());
  return deg === 180 ? "180 (landed switch)" : `${deg}`;
}
