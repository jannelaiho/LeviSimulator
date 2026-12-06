/**
 * Air tricks: flips (W front / S back) and spins (A / D) while airborne, on skis or on foot.
 * Plain TS over SimState. The renderer reads p.trick.flip / p.trick.spin to rotate the avatar.
 *
 * A key held at take-off doesn't count until it's released once (so tucking off a lip doesn't
 * auto-flip you). Rotation builds up while the key is held; when released it keeps a little momentum
 * and is gently pulled to the nearest clean landing angle. Land within ~40° of upright, or else.
 */
import { clamp, pick, rand, toast } from "./state";
import type { SimInput, SimState } from "./types";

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
  /** how long the flip / spin key has been held (a quick tap to steer is not a trick) */
  holdF?: number;
  holdR?: number;
}

/** Seconds a key must be held in the air before it starts a flip / spin. */
const HOLD = 0.22;

const TAU = Math.PI * 2;
const FLIP_MAX = 8.2; // rad/s
const SPIN_MAX = 9.5;

/** Call every airborne tick (after take-off). */
export function trickAir(s: SimState, inp: SimInput, dt: number, onSkis: boolean): void {
  const p = s.player;
  let t = p.trick;
  if (!t) t = p.trick = { flip: 0, spin: 0, fv: 0, sv: 0, armF: Math.abs(inp.forward) < 0.1, armR: Math.abs(inp.right) < 0.1 };
  if (!t.armF && Math.abs(inp.forward) < 0.1) t.armF = true;
  if (!t.armR && Math.abs(inp.right) < 0.1) t.armR = true;
  const drunk = s.stats.intox / 100;
  // drunk: slower to react, and the body does its own thing a bit
  const ctl = (onSkis ? 1 : 0.8) * (1 - drunk * 0.35);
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
  // landing assist: with the keys released, settle onto the nearest clean angle
  if (Math.abs(f) <= 0.1) t.flip += (Math.round(t.flip / TAU) * TAU - t.flip) * (1 - Math.exp(-5 * dt));
  if (Math.abs(r) <= 0.1) t.spin += (Math.round(t.spin / Math.PI) * Math.PI - t.spin) * (1 - Math.exp(-5 * dt));
}

/**
 * Call on touchdown. Returns a crash line if the landing failed (caller crashes), else null.
 * Scores the trick (fun + toast) and clears it.
 */
export function trickLand(s: SimState, onSkis: boolean): string | null {
  const p = s.player;
  const t = p.trick;
  p.trick = null;
  if (!t) return null;
  const flipRes = t.flip - Math.round(t.flip / TAU) * TAU;
  const spinRes = t.spin - Math.round(t.spin / Math.PI) * Math.PI;
  const flips = Math.round(Math.abs(t.flip) / TAU);
  const halfSpins = Math.round(Math.abs(t.spin) / Math.PI);
  const tried = Math.abs(t.flip) > 1.2 || Math.abs(t.spin) > 1.2;
  // forgiving: only a clearly botched rotation crashes you; on foot you'd have to really try
  const flipTol = onSkis ? 1.25 : 1.7;
  const spinTol = onSkis ? 1.3 : 1.7;
  if (Math.abs(flipRes) > flipTol) {
    return flipRes * Math.sign(t.flip || 1) > 0
      ? pick(s, ["Over-rotated. You land on your back and keep going. YARD SALE!", "Too much flip. The mountain catches you with your face."])
      : pick(s, ["Under-rotated. You land on your head like a lawn dart.", "Half a flip short. The snow thanks you for the headbutt."]);
  }
  if (Math.abs(spinRes) > spinTol)
    return pick(s, ["You landed sideways. Skis and knees disagree. YARD SALE!", "Spin not finished. Neither are you, apparently."]);
  if (!tried || (flips === 0 && halfSpins === 0)) return null;

  const drunk = s.stats.intox / 100;
  const name = trickName(flips, Math.sign(t.flip), halfSpins);
  const fun = (flips * 7 + halfSpins * 2.5 + (flips && halfSpins ? 4 : 0)) * (onSkis ? 1 : 0.7) * (1 + drunk);
  s.stats.fun += fun;
  if (halfSpins % 2 === 1 && onSkis) {
    // landed switch: you scrub speed spinning back round
    p.vx *= 0.7;
    p.vz *= 0.7;
  }
  const sc = styleScore(s, Math.round((flips * 70 + halfSpins * 25 + (flips && halfSpins ? 40 : 0)) * (onSkis ? 1 : 0.7) * (1 + drunk)));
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

// ---------------------------------------------------------------- (content) style points + combos
/**
 * Style points: every clean trick scores points; landing another within COMBO_WINDOW game minutes
 * (≈ real seconds) chains a combo with a growing multiplier. Any crash (s.record.crashes moves) breaks
 * the chain. Saved as an optional loose `style` field on SimState (old saves simply lack it).
 */
export interface StyleState {
  /** points in the current combo chain */
  chain: number;
  /** tricks in the current chain */
  combo: number;
  /** s.time of the last clean landing */
  lastT: number;
  /** s.record.crashes at the last clean landing (a crash since then breaks the chain) */
  crashes: number;
  /** best chain ever / today, and the day `today` belongs to */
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
/** The current chain, or 0 if it has already timed out / been broken by a crash. */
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
