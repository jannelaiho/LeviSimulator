/**
 * Bladder + going for a pee. Plain TS over SimState, deterministic (rand(s) only).
 *
 * Stats.bladder 0..100 (absent on old saves = 0): +10 per alcoholic drink (detected from s.record.drinks)
 * and a slow rise over time. The "Pee" action from PEE_SHOW, a one-time hint at PEE_URGENT; at 100, outdoors on foot,
 * you go where you stand.
 * Command { type: "pee" }: outdoors, walking, standing still-ish -> PlayerState.pee (render hint: pose,
 * steam, yellow snow in src/player/pee.ts) for a few seconds (longer the fuller you are), emptying the
 * bladder as it goes. Witnesses / the poliisi are render-side, so the command carries them (seen = people
 * within ~10 m, police = an officer saw it: small fine + heat). Indoors (WC): empties, or at a busy bar /
 * club late at night you queue for it first (the pee dance).
 *
 * More fun:
 *  - Snow writing: while going, W/S/A/D steer the stream (PeeAct.ax / az, metres in the player's frame:
 *    ax right, az forward). The reach is limited by the pressure left (it shrinks as you empty), drink
 *    adds a sway. Space or E stops early (not when you couldn't hold it).
 *  - Bursting (bladder >= BURST): the walk goes knock-kneed and wobbly (peeWalk) and the render side does
 *    the pee dance when you stand still.
 *  - Lamp post (cmd.lamp, render-side hit test) below -20 °C (tempC): a small amber icicle.
 *  - Distance contest (cmd.vs, from another player's relayed result, src/player/pee.ts).
 *  - Hidden record (PeeState.n / art / best / lamps / wins), shown on the profile sheet once you have one.
 */
import { brawlState } from "./brawlState";
import { clamp, day, hourOfDay, pick, rand, toast, quip } from "./state";
import { addHeat } from "./wanted";
import type { SimInput, SimState } from "./types";

export const PEE_DUR = 5;
export const PEE_SHOW = 65;
export const PEE_URGENT = 80;
const PER_DRINK = 10;
// Per second: roughly half the old 0.08 + 0.1 so the need comes about half as often.
const BASE_FILL = 0.04;
const INTOX_FILL = 0.05;
export const PEE_BURST = 88;
const AIM_SPEED = 1.1;
const AIM_SIDE = 0.9;
const AIM_MIN = 0.25;
const FINE = 40;

export interface PeeCommand {
  type: "pee";
  seen?: number;
  police?: boolean;
  indoors?: boolean;
  busy?: boolean;
  stop?: boolean;
  lamp?: boolean;
  /** distance contest result against another player (metres) */
  vs?: { nick: string; me: number; them: number };
}

export interface PeeAct {
  t: number;
  dur: number;
  auto: boolean;
  from: number;
  ax?: number;
  az?: number;
  /** furthest az reached, metres drawn in the snow */
  reach?: number;
  drawn?: number;
  lamp?: boolean;
}

export interface PeeState {
  drinks: number;
  hinted: boolean;
  /** seconds left in a WC queue (indoors), people ahead when it started */
  queue?: number;
  ahead?: number;
  /** hidden record: pees, metres of snow writing, longest reach (m), lamp icicles, contests won */
  n?: number;
  art?: number;
  best?: number;
  lamps?: number;
  wins?: number;
  badges?: string[];
}

function peeState(s: SimState): PeeState {
  return (s.pee ??= { drinks: s.record.drinks, hinted: false });
}
export const peeRecord = (s: SimState): PeeState | null => s.pee ?? null;

export const bladderOf = (s: SimState): number => s.stats.bladder ?? 0;

export function tempC(s: SimState): number {
  const h = hourOfDay(s) + (s.time % 60) / 60;
  const d = day(s);
  return Math.round(-18 + 6 * Math.cos(((h - 15) / 24) * Math.PI * 2) - 5 * Math.sin(d * 1.7));
}

export const peeReach = (bladder: number): number => 0.3 + 1.4 * Math.min(1, Math.max(0, bladder) / 75);

export function canPee(s: SimState): boolean {
  const p = s.player;
  return p.mode === "walk" && !s.interior && !s.blackout && p.grounded && !p.trip && !p.fall && !s.ice?.swim && !p.pee;
}

function start(s: SimState, auto: boolean): void {
  const p = s.player;
  const from = bladderOf(s);
  p.pee = { t: 0, dur: Math.max(3, 3 + 5 * (from / 100)), auto, from, ax: 0, az: Math.min(0.55, peeReach(from)), reach: 0, drawn: 0 };
  p.vx *= 0.3;
  p.vz *= 0.3;
}

function finish(s: SimState, a: PeeAct, early: boolean): void {
  const ps = peeState(s);
  const reach = a.reach ?? 0;
  const drawn = a.drawn ?? 0;
  ps.n = (ps.n ?? 0) + 1;
  ps.art = Math.round(((ps.art ?? 0) + drawn) * 100) / 100;
  const prevBest = ps.best ?? 0;
  if (reach > prevBest) ps.best = Math.round(reach * 100) / 100;
  const badges = (ps.badges ??= []);
  const badge = (id: string, text: string): boolean => {
    if (badges.includes(id)) return false;
    badges.push(id);
    toast(s, text, "good");
    return true;
  };
  if (drawn >= 3 && badge("art1", "Your first snow signature. It will last until the next snowfall.")) return;
  if ((ps.art ?? 0) >= 25 && badge("art25", "Pee artist: 25 m of snow calligraphy. The Lapland Art Council won't return your calls.")) return;
  if (reach >= 1.5 && prevBest < 1.5 && badge("far", `Personal best: ${reach.toFixed(2)} m. Nobody measured, but you know.`)) return;
  if (!early && reach >= 1.0 && reach > prevBest + 0.05 && prevBest >= 1.0) toast(s, `New personal best: ${reach.toFixed(2)} m.`, "good");
}

export function applyPeeCommand(s: SimState, cmd: PeeCommand): void {
  const st = s.stats;
  const p = s.player;
  const ps = peeState(s);
  if (cmd.indoors) {
    if (!s.interior) return;
    const h = hourOfDay(s);
    const late = h >= 21 || h < 4;
    if (cmd.busy && late && bladderOf(s) >= 25) {
      if (ps.queue != null) {
        toast(s, `Still ${Math.max(1, Math.ceil(ps.queue / 9))} ahead of you. Keep dancing.`, "info");
        return;
      }
      if (rand(s) < 0.75) {
        ps.queue = 14 + rand(s) * 22;
        ps.ahead = Math.max(1, Math.ceil(ps.queue / 9));
        toast(s, `WC queue: ${ps.ahead} ahead. You start the pee dance.`, "info");
        return;
      }
    }
    st.bladder = 0;
    ps.hinted = false;
    return;
  }
  if (cmd.stop) {
    const a = p.pee;
    if (a && !a.auto && a.t > 0.3) {
      p.pee = null;
      finish(s, a, true);
    }
    return;
  }
  if (cmd.lamp) {
    const a = p.pee;
    if (!a || a.lamp) return;
    a.lamp = true;
    const t = tempC(s);
    const deg = `${t < 0 ? "−" : ""}${Math.abs(t)} °C`;
    if (t <= -20) {
      ps.lamps = (ps.lamps ?? 0) + 1;
      toast(
        s,
        pick(s, [
          `${deg}. It freezes on the lamp post as a small amber icicle. Public art, technically.`,
          `The lamp post, ${deg}: a little amber icicle forms. The town will remember. Briefly.`,
        ]),
        "drunk",
      );
    } else toast(s, pick(s, ["The lamp post has seen worse.", `Only ${deg}: too warm for an icicle. Disappointing.`]), "info");
    return;
  }
  if (cmd.vs) {
    const { nick, me, them } = cmd.vs;
    if (!(Number.isFinite(me) && Number.isFinite(them))) return;
    const who = String(nick).slice(0, 16);
    if (Math.abs(me - them) < 0.05) toast(s, `Distance contest with ${who}: a draw at ${me.toFixed(2)} m. Nobody shakes hands.`, "info");
    else if (me > them) {
      ps.wins = (ps.wins ?? 0) + 1;
      toast(s, `Distance contest: ${me.toFixed(2)} m vs ${who}'s ${them.toFixed(2)} m. You win. Don't tell your mother.`, "good");
    } else toast(s, `Distance contest: ${who} wins, ${them.toFixed(2)} m to your ${me.toFixed(2)} m. Hydrate.`, "bad");
    return;
  }
  if (!canPee(s)) return;
  start(s, false);
  st.warmth = clamp(st.warmth - 3, 0, 100);
  const b = brawlState(s);
  if (cmd.police) {
    addHeat(s, 6, "public urination");
    b.dignity = clamp(b.dignity - 5, 0, 100);
    st.money = Math.max(0, st.money - FINE);
    toast(
      s,
      pick(s, [
        `The poliisi saw that. Notebook out: public urination, €${FINE}.`,
        `Right in front of the poliisi. "Järjestyslaki." €${FINE}, and a long look.`,
      ]),
      "bad",
    );
  } else if ((cmd.seen ?? 0) > 0) {
    b.dignity = clamp(b.dignity - 3, 0, 100);
    toast(
      s,
      pick(s, [
        "Public urination. Someone films it for the group chat.",
        "Witnesses. Finnish ones, so nobody will ever mention it.",
        "A family walks past. Nobody makes eye contact.",
      ]),
      "bad",
    );
  } else if (st.intox > 40 && rand(s) < 0.3) {
    toast(
      s,
      pick(s, [
        "Steam rises into the polar night. Majestic, in a way.",
        "A reindeer watches without judgement.",
        "You lose a staring contest with a pine tree.",
      ]),
      "drunk",
    );
  }
}

export function peeWalk(s: SimState, inp: SimInput): SimInput {
  if (bladderOf(s) < PEE_BURST || s.player.pee || s.player.mode !== "walk") return inp;
  const moving = Math.abs(inp.forward) + Math.abs(inp.right) > 0.1;
  if (!moving) return inp;
  const k = (bladderOf(s) - PEE_BURST) / (100 - PEE_BURST);
  const sway = Math.sin(s.time * 9) * (0.18 + 0.12 * k);
  return { ...inp, forward: inp.forward * 0.85, right: clamp(inp.right + sway, -1, 1), run: inp.run && Math.sin(s.time * 1.3) > -0.2 };
}

export function stepPee(s: SimState, inp: SimInput, dt: number): boolean {
  const p = s.player;
  const st = s.stats;
  const ps = peeState(s);
  let bl = st.bladder ?? 0;

  if (s.record.drinks > ps.drinks) bl += (s.record.drinks - ps.drinks) * PER_DRINK;
  ps.drinks = s.record.drinks;
  bl += dt * (BASE_FILL + INTOX_FILL * (st.intox / 100));
  bl = clamp(bl, 0, 100);

  if (ps.queue != null) {
    if (!s.interior) {
      ps.queue = undefined;
      quip(s, "You gave up your place in the WC queue.", "info", 10);
    } else {
      ps.queue -= dt;
      if (ps.queue <= 0) {
        ps.queue = undefined;
        bl = 0;
        ps.hinted = false;
        toast(
          s,
          pick(s, [
            "Your turn at last. The relief is almost spiritual.",
            "Finally. Someone has written a poem on the wall. It's not bad.",
            "In. Out. Somebody knocks the whole time.",
          ]),
          "good",
        );
      }
    }
  }

  const a = p.pee;
  if (a) {
    if (p.mode !== "walk" || s.interior || s.blackout || p.fall || (inp.jump && !a.auto && a.t > 0.3)) {
      p.pee = null;
      finish(s, a, true);
    } else {
      a.t += dt;
      const reachMax = Math.max(AIM_MIN, peeReach(bl));
      const ox = a.ax ?? 0,
        oz = a.az ?? 0.55;
      let ax = ox + inp.right * AIM_SPEED * dt + Math.cos(a.t * 2.3) * 0.35 * (st.intox / 100) * dt;
      let az = oz + inp.forward * AIM_SPEED * dt;
      ax = clamp(ax, -AIM_SIDE, AIM_SIDE);
      az = clamp(az, AIM_MIN, reachMax);
      a.ax = ax;
      a.az = az;
      if (a.t > 0.6) {
        a.drawn = (a.drawn ?? 0) + Math.hypot(ax - ox, az - oz);
        a.reach = Math.max(a.reach ?? 0, az);
      }
      bl = Math.min(bl, a.from * Math.max(0, 1 - a.t / a.dur));
      if (a.t >= a.dur) {
        bl = 0;
        p.pee = null;
        finish(s, a, false);
      }
    }
  }
  st.bladder = bl;
  if (bl < 50) ps.hinted = false;

  if (!p.pee && !ps.hinted && bl >= PEE_URGENT && !s.blackout && ps.queue == null) {
    const n = s.events.length;
    quip(s, "You need to pee. E somewhere discreet, or a WC.", "info", 20);
    if (s.events.length > n) ps.hinted = true;
  }
  if (!p.pee && bl >= 100 && canPee(s)) {
    start(s, true);
    brawlState(s).dignity = clamp(brawlState(s).dignity - 6, 0, 100);
    st.fun = Math.max(0, st.fun - 2);
    toast(s, "Couldn't hold it. Right here, then.", "bad");
  }
  return !!p.pee;
}
