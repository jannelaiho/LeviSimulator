/**
 * Slapstick brawling: swings, getting knocked down, heat, the police and the putka.
 * Plain TS over SimState; no three.js. The render side (src/npc) resolves who got hit and reports
 * back with BrawlCommands; the sim owns the player's state and the consequences.
 */
import { confiscateGuns, ownedGuns } from "./guns"; // (guns)
import { isGun } from "../combat/weapons"; // (police)
import { stepWalk } from "./physics"; // (police) the escort walk
import { BLACKOUT_FADE } from "./stats";
import { slideBody } from "./fall";
import { onStairs } from "./climbShape";
import { confiscateStolenSkis } from "./stolenSkis";
import { WEAPONS } from "../combat/weapons";
import { clamp, day, hourOfDay, pick, rand, toast } from "./state";
import type { InteriorWorld, SimInput, SimState, SimWorld } from "./types";
import {
  DEFAULT_MOVE,
  DODGE_CD,
  DODGE_SLIP,
  DODGE_T,
  GETUP_GRACE,
  GUARD_BROKEN,
  GUARD_RAISE,
  isKick,
  MOVES,
  sloppiness,
  stunScale,
  type MoveId,
  type Zone,
} from "../combat/moves"; // (fight2)
import { addHeat, clearWanted, coolRate, tickWanted, wantedOf, type WantedState } from "./wanted";

export type SwingKind = "punch" | "haymaker" | "shove";

export interface BrawlState {
  /** police interest 0..100 */
  heat: number;
  /** 0..100, lost when you get flattened */
  dignity: number;
  /** seconds left lying in the snow (stunned) */
  downT: number;
  /** how long the current knockdown lasts in total (animation) */
  downTotal: number;
  /** knocked onto the back (else face down); p.yaw holds the lying frame (sim/fall.ts lieYaw) */
  downBack?: boolean;
  /** a trip: caught on hands and knees rather than flat */
  downHands?: boolean;
  /** the swing being thrown (animation + when it lands) */
  swing: {
    kind: SwingKind;
    t: number;
    dur: number;
    hitAt: number;
    miss: boolean;
    fell: boolean /** (fight2) the detailed move (src/combat/moves.ts), time stretch, metres to step in during the wind-up, landed */;
    move?: MoveId;
    slow?: number;
    step?: number;
    hit?: boolean;
  } | null;
  /** increments every time a swing reaches its impact frame (the renderer resolves it) */
  strikeSeq: number;
  strikeKind: SwingKind;
  strikeMiss: boolean;
  /** spam meter: rises per swing, decays; makes swings cost more energy */
  spam: number;
  /** real seconds since the player last landed / took a hit */
  calm: number;
  /** venue bans: venue id -> game minute when they serve you again */
  bans: Record<string, number>;
  /** putka sequence (fade handled through SimState.blackout) */
  putka: { applied: boolean } | null;
  /** the police van is on its way (set by the renderer, saved for the HUD) */
  policeComing: boolean;
  msgCd: number;
  /** total fights for the record */
  knockdowns: number;
  /** (barfight) being carried out of a bar by the bouncer: interior id + seconds carried */
  eject?: { id: string; t: number; why?: string } | null; // (barfix) why: what the player did ("for throwing punches")
  /** (barfight) thrown out: venue id -> game minute when the door lets you back in */
  barOut?: Record<string, number>;
  /** (barfight) this bar fight got serious (someone knocked out / a weapon used): the poliisi get a call */
  barBad?: boolean;
  // ---- (fight2) moves, defence, stun (src/combat/moves.ts)
  /** the move of the last strike (strikeKind is its legacy kind) */
  strikeMove?: MoveId;
  /** jab-cross-hook string: index of the next punch, seconds since the last swing ended */
  combo?: number;
  sinceSwing?: number;
  /** guard: key held, how far up (0..1), seconds it stays broken */
  guardHeld?: boolean;
  guard?: number;
  guardBroken?: number;
  /** dodge / step back in progress: elapsed s, world direction; cooldown */
  dodge?: { t: number; dx: number; dz: number } | null;
  dodgeCd?: number;
  /** decaying count of recent hits taken (diminishing stun), get-up grace seconds, groggy 0..1 (1 = knocked out) */
  stunRecent?: number;
  grace?: number;
  groggy?: number;
  /** last hit taken: zone, side, seconds ago (the avatar's reaction pose), and a counter (camera kick, sounds) */
  react?: { zone: Zone; side: number; t: number; k: number; blocked: boolean } | null;
  hitSeq?: number;
  /** counters (tests): blocked, broken guards, slipped by dodging */
  blocks?: number;
  slips?: number;
}

export type BrawlCommand =
  /** (fight2) move: the detailed move (its base kind must be `kind`); step: metres to close in the wind-up (hit magnetism) */
  | { a: "swing"; kind: SwingKind; move?: MoveId; step?: number }
  /** (fight2) guard held / released; a dodge / step back along the world direction (dx, dz) */
  | { a: "guard"; on: boolean }
  | { a: "dodge"; dx: number; dz: number }
  /** the renderer resolved a strike: hit / knockdown / the venue it happened next to */
  | {
      a: "landed";
      hit: boolean;
      knockedDown: boolean;
      deer: boolean;
      venueId: string | null;
      venueName: string | null;
      indoor?: boolean;
      weapon?: boolean /** (fight2) */;
      move?: MoveId;
      onDowned?: boolean;
    }
  /** (barfight) the bouncer has hold of you: carried to the door and thrown out into the snow */
  | { a: "eject"; why?: string } // (barfix) the reason, for the toast
  /** an NPC hit the player */
  | {
      a: "getHit";
      strength: number;
      dx: number;
      dz: number;
      by: string;
      text: string /** (fight2) where it landed, the side it came from (-1..1), the move, a guard doesn't stop it */;
      zone?: Zone;
      side?: number;
      move?: MoveId;
      breaksGuard?: boolean;
    }
  | { a: "police"; coming: boolean }
  /** (police) caught: (vx, vz) = beside the officers' van (you're walked there and booked; omit = on the spot) */
  | { a: "arrested"; vx?: number; vz?: number };

const SWING: Record<SwingKind, { dur: number; hitAt: number; energy: number }> = {
  punch: { dur: 0.34, hitAt: 0.13, energy: 0.8 },
  haymaker: { dur: 0.85, hitAt: 0.5, energy: 2.5 },
  shove: { dur: 0.45, hitAt: 0.2, energy: 0.6 },
};

export function knockdownDuration(strength: number, drunk: number, stunScale: number, knockedOut: boolean): number {
  const intox = clamp(drunk, 0, 1);
  const str = clamp(strength, 1, 3);
  if (knockedOut) return 4 + intox;
  return 1.7 + str * 0.7 + intox * 0.9 + (1 - clamp(stunScale, 0, 1)) * 0.3;
}

/** Heat at which the police van is called (main.ts reads this). */
export const POLICE_HEAT = 80;
export const BAN_MINUTES = 150;

export function brawlState(s: SimState): BrawlState {
  if (!s.brawl) {
    s.brawl = {
      heat: 0,
      dignity: 100,
      downT: 0,
      downTotal: 0,
      swing: null,
      strikeSeq: 0,
      strikeKind: "punch",
      strikeMiss: false,
      spam: 0,
      calm: 99,
      bans: {},
      putka: null,
      policeComing: false,
      msgCd: 0,
      knockdowns: 0,
    };
  }
  return s.brawl;
}

/** Is the player banned from being served at this venue right now? */
export function bannedAt(s: SimState, venueId: string | null): boolean {
  const b = s.brawl;
  if (!b || !venueId) return false;
  const until = b.bans[venueId];
  return until !== undefined && s.time < until;
}

/** (barfight) venue kinds where you can start a fight indoors (and get thrown out for it) */
const FIGHT_KINDS = new Set(["bar", "club", "restaurant"]);
/** (barfight) minutes the door stays shut after being thrown out */
export const THROWN_OUT_MINUTES = 60;

/** (barfight) The venue of the interior the player is standing in, if fights can happen there. */
export function fightVenue(s: SimState, w: SimWorld): { id: string; name: string } | null {
  const it = s.interior;
  if (!it || s.player.mode !== "inside") return null;
  const id = it.id.split(":")[0];
  const v = w.features.venues.find((q) => q.id === id);
  return v && FIGHT_KINDS.has(v.kind) ? { id: v.id, name: v.name } : null;
}

/** (barfight) Can the player throw a punch indoors right now (standing in a bar / club / restaurant)? */
export function fightIndoors(s: SimState, w: SimWorld): boolean {
  return !!fightVenue(s, w) && (s.interior?.seat ?? -1) < 0 && !s.brawl?.eject;
}

/** (barfight) Still shown the door at this venue (thrown out recently)? */
export function thrownOutOf(s: SimState, venueId: string): boolean {
  const until = s.brawl?.barOut?.[venueId];
  return until !== undefined && s.time < until;
}

export function applyBrawlCommand(s: SimState, c: BrawlCommand, w: SimWorld): void {
  const b = brawlState(s);
  const p = s.player;
  const st = s.stats;
  switch (c.a) {
    case "swing": {
      if ((p.mode !== "walk" && p.mode !== "ski" && !fightIndoors(s, w)) || b.downT > 0 || b.swing || b.putka || b.eject) return;
      // (fight2) which move: an explicit one (kicks, a context move) or the next punch of the jab-cross-hook string
      let move: MoveId = c.move && MOVES[c.move]?.base === c.kind ? c.move : DEFAULT_MOVE[c.kind];
      if (c.kind === "punch" && !c.move) {
        const n = (b.sinceSwing ?? 9) < 0.55 ? (b.combo ?? 0) % 3 : 0;
        move = n === 0 ? "jab" : n === 1 ? "cross" : "hook";
        b.combo = n + 1;
      } else if (c.kind === "punch") b.combo = 0;
      // a dropkick needs a run-up or to be in the air already; otherwise it's a push kick
      if (move === "dropkick" && p.mode !== "inside" && Math.hypot(p.vx, p.vz) < 4 && p.grounded) move = "pushkick";
      const kind = MOVES[move].base;
      const def = SWING[kind];
      const md = MOVES[move];
      const tired = st.energy < 8;
      const cost = md.energy * (1 + b.spam * 0.6) * (tired ? 0.5 : 1);
      void def;
      st.energy = clamp(st.energy - cost, 0, 100);
      b.spam = Math.min(6, b.spam + 1);
      const drunk = st.intox / 100;
      const sl = sloppiness(drunk);
      // (fight2) accuracy is mostly geometry now (src/combat/hit.ts sweeps the limb, drink throws it off line);
      // a residual roll for drink and exhaustion: you swing at the wrong one of the two people you see
      let missP = drunk * 0.3 + (tired ? 0.2 : 0);
      if (kind === "shove") missP *= 0.5;
      const miss = rand(s) < missP;
      // an improvised weapon (sim/crime.ts) swings slower or faster than a fist
      const wpn = kind !== "shove" && !isKick(move) ? s.crime?.weapon?.id : undefined;
      const slow = (tired ? 1.4 : 1) * (wpn ? WEAPONS[wpn].speed : 1) * sl.slow;
      const step = Number.isFinite(c.step) ? clamp(c.step ?? 0, 0, 0.6) : 0;
      b.swing = { kind, t: 0, dur: md.dur * slow, hitAt: md.hitAt * slow, miss, fell: move === "dropkick", move, slow, step };
      b.guard = 0;
      b.dodge = null;
      if (tired && b.msgCd <= 0) {
        toast(s, "Your punches have the energy of a wet mitten. Eat something.", "bad");
        b.msgCd = 8;
      }
      break;
    }
    case "guard":
      b.guardHeld = !!c.on; // (fight2)
      break;
    case "dodge": {
      // (fight2) a quick step out of the way: a short window where blows slip past
      if ((p.mode !== "walk" && p.mode !== "ski" && !fightIndoors(s, w)) || b.downT > 0 || b.swing || b.putka || b.eject || (b.dodgeCd ?? 0) > 0) return;
      const l = Math.hypot(c.dx, c.dz);
      if (!(l > 1e-3)) return;
      b.dodge = { t: 0, dx: c.dx / l, dz: c.dz / l };
      b.dodgeCd = DODGE_CD;
      st.energy = clamp(st.energy - 1.5, 0, 100);
      break;
    }
    case "landed": {
      b.calm = 0;
      // (fight2) a big swing or a kick that meets nothing: drink (or skis) can put you on the floor
      const mv = c.move ?? b.strikeMove;
      if (b.swing) b.swing.hit = c.hit;
      if (!c.hit && b.swing && mv && (mv === "haymaker" || isKick(mv)) && !b.swing.fell) {
        const fallP = sloppiness(st.intox / 100).selfFall * (mv === "haymaker" ? 0.9 : 0.85) + (p.mode === "ski" && isKick(mv) ? 0.35 : 0);
        if (rand(s) < fallP) b.swing.fell = true;
      }
      if (!c.hit) return;
      const k = b.strikeKind;
      if (c.deer) {
        addHeat(s, 6, "punching a reindeer");
        st.fun += 1;
        return;
      }
      if (c.indoor) {
        // (barfight) a scuffle in a bar is the bouncer's business; a knockout or a weapon is the poliisi's
        if (c.knockedDown || c.weapon) b.barBad = true;
        if (c.knockedDown) addHeat(s, 10, "a bar fight");
        st.fun += c.knockedDown ? 5 : k === "shove" ? 1 : 2;
        if (c.knockedDown) b.knockdowns++;
        if (c.venueId) b.bans[c.venueId] = s.time + BAN_MINUTES; // (the bartender's shout says it; no toast)
        break;
      }
      // (fight2) per move; putting the boot into someone already on the ground counts a lot more
      if (c.onDowned) addHeat(s, (mv ? MOVES[mv].heat : 16) + 6, "kicking someone who was down");
      else
        addHeat(
          s,
          (mv ? MOVES[mv].heat : k === "haymaker" ? 13 : k === "punch" ? 8 : 4) + (c.knockedDown ? 8 : 0),
          mv && isKick(mv) ? "kicking people" : "brawling",
        );
      st.fun += c.knockedDown ? 5 : k === "shove" ? 1 : 2;
      if (c.knockedDown) b.knockdowns++;
      if (c.venueId) {
        const was = bannedAt(s, c.venueId);
        b.bans[c.venueId] = s.time + BAN_MINUTES;
        if (!was) toast(s, `The staff at ${c.venueName ?? "the bar"} saw that. You're not getting served there for a while.`, "bad");
      }
      break;
    }
    case "getHit": {
      if (b.putka || b.downT > 0 || b.eject || p.mode === "lift" || (p.mode === "inside" && !fightVenue(s, w))) return;
      const dx = Number.isFinite(c.dx) ? c.dx : 0,
        dz = Number.isFinite(c.dz) ? c.dz : 0;
      let str = clamp(c.strength, 1, 3);
      const fight = c.by === "person" || c.by === "bouncer" || c.by === "patrol"; // (fight2) a blow, not an animal / a vehicle
      // (fight2) slipped it: inside the dodge window the blow goes past
      if (fight && b.dodge && b.dodge.t >= DODGE_SLIP[0] && b.dodge.t <= DODGE_SLIP[1] && str < 3) {
        b.slips = (b.slips ?? 0) + 1;
        b.calm = 0;
        return;
      }
      // (fight2) guard: only against what comes from the front ((dx, dz) points from the attacker to us)
      const yaw = s.interior && p.mode === "inside" ? s.interior.yaw : p.yaw;
      const front = -(dx * -Math.sin(yaw) + dz * -Math.cos(yaw)) > 0.2;
      const guarded = fight && (b.guard ?? 0) > 0.6 && front && c.by !== "bouncer";
      let broke = false;
      if (guarded) {
        if (c.breaksGuard || str >= 3) {
          broke = true;
          b.guard = 0;
          b.guardBroken = GUARD_BROKEN;
          str = Math.max(1, str - 1);
        } else {
          // blocked on the forearms: a shove backwards, a bit of energy, no harm done
          b.blocks = (b.blocks ?? 0) + 1;
          b.calm = 0;
          st.energy = clamp(st.energy - 1, 0, 100);
          p.vx += dx * 0.7;
          p.vz += dz * 0.7;
          b.react = { zone: "body", side: c.side ?? 0, t: 0, k: 0.35, blocked: true };
          b.hitSeq = (b.hitSeq ?? 0) + 1;
          return;
        }
      }
      if (s.interior && s.interior.seat >= 0) s.interior.seat = -1; // (barfight) knocked off the bar stool
      const drunk = st.intox / 100;
      const zone: Zone = c.zone ?? "head";
      b.calm = 0;
      b.swing = null;
      b.dodge = null;
      st.energy = clamp(st.energy - 4 * str, 0, 100);
      b.dignity = clamp(b.dignity - 7 * str, 0, 100);
      st.fun += 1; // it's a story
      // (fight2) diminishing stun and a get-up grace: no stun-lock. A big hit (str 3: thrown, headbutted, run
      // over) still floors you; ordinary blows put you down less the more of them you've just taken.
      const scale = stunScale(b.stunRecent ?? 0);
      b.stunRecent = (b.stunRecent ?? 0) + 1;
      const skis = p.mode === "ski";
      const ice = !!s.ice?.lakeId; // (fight2) no footing on lake ice
      const groggy = b.groggy ?? 0;
      let downP =
        str >= 3
          ? 1
          : (str === 2 ? 0.5 : 0.1) +
            drunk * 0.35 +
            (skis ? 0.3 : 0) +
            (ice ? 0.25 : 0) +
            (st.energy < 10 ? 0.3 : 0) +
            groggy * 0.35 +
            (zone === "leg" ? 0.1 : 0);
      if (str < 3) downP *= scale;
      if (broke) downP *= 0.5;
      if ((b.grace ?? 0) > 0 && str < 3) downP = 0;
      const down = !fight ? str >= 2 || rand(s) < 0.25 + drunk * 0.5 || st.energy < 10 : rand(s) < downP;
      // groggy builds up from blows to the head; full = knocked out cold for a while
      b.groggy = clamp(groggy + (zone === "head" ? 0.16 : 0.05) * str * (fight ? 1 : 0.5), 0, 1);
      const out = fight && b.groggy >= 1;
      // momentum from the blow (m/s): a punch rocks you back a step, a tackle / throw carries you metres;
      // an impulse on top of what you were doing: walking into a punch stops you harder, already
      // reeling away takes less; NaN-guarded. (fight2) on skis you have no grip at all.
      const push = (str === 3 ? 5 : str === 2 ? 3.2 : 1.7) * (skis ? 1.3 : ice ? 1.25 : 1) * (broke ? 0.7 : 1) * (c.move === "pushkick" ? 1.3 : 1);
      const along = p.vx * dx + p.vz * dz;
      const dv = clamp(push - along, push * 0.4, push * 1.4);
      p.vx += dx * dv;
      p.vz += dz * dv;
      if (!Number.isFinite(p.vx + p.vz)) p.vx = p.vz = 0;
      p.stumbleX += dx * push * 0.4;
      p.stumbleZ += dz * push * 0.4;
      b.react = { zone, side: c.side ?? 0, t: 0, k: Math.min(1, 0.45 + str * 0.25), blocked: false };
      b.hitSeq = (b.hitSeq ?? 0) + 1;
      if (down || out) {
        // (fight2) the harder the hit, the longer it takes to get up; knocked out = a long lie
        b.downT = b.downTotal = knockdownDuration(str, drunk, scale, out);
        if (out) b.groggy = 0.35;
        // knocked backwards: on the back, head in the push direction, facing the attacker once up
        b.downBack = !(zone === "leg" && rand(s) < 0.5); // (fight2) the legs going: forwards onto the hands sometimes
        b.downHands = !b.downBack;
        p.yaw = b.downBack ? Math.atan2(dx, dz) : Math.atan2(-dx, -dz);
        if (s.interior) s.interior.yaw = p.yaw; // (barfight) the indoor figure lies the same way
        if (c.by === "bouncer") st.warmth = clamp(st.warmth - 12, 0, 100);
        const text = out ? "Lights out. When they come back on, everyone is looking at you." : c.text || pick(s, p.mode === "inside" ? KNOCKED_IN : KNOCKED); // (barfight) indoor lines
        toast(s, `${text} Dignity ${Math.round(b.dignity)}.`, "bad");
      }
      break;
    }
    case "police":
      if (c.coming) toast(s, "NII-NAU NII-NAU! A poliisi van is coming. Run, or get indoors.", "bad");
      else if (b.policeComing) toast(s, "The poliisi lose interest. Somewhere a sauna is calling them.", "good");
      b.policeComing = c.coming;
      break;
    case "arrested":
      arrest(s, w, c.vx, c.vz); // (police) vx, vz: beside the van, where you're walked to
      break;
    case "eject": {
      // (barfight) grabbed: no more swinging, carried to the door (stepBrawl), then out into the snow
      const v = fightVenue(s, w);
      if (!v || b.eject || b.putka) return;
      b.eject = { id: s.interior!.id, t: 0, why: typeof c.why === "string" ? c.why.slice(0, 60) : "" }; // (barfix)
      b.swing = null;
      b.downT = 0;
      s.interior!.seat = -1;
      p.vx = p.vz = 0;
      break;
    }
  }
}

/**
 * Per-tick brawl update. Returns true while the player is stunned (the caller then skips the
 * normal movement step for this tick).
 */
export function stepBrawl(s: SimState, w: SimWorld, dt: number): boolean {
  tickWanted(s, w, dt); // the wanted level / pursuit phases (sim/wanted.ts)
  const b = s.brawl;
  if (!b) return false;
  const p = s.player;
  b.msgCd -= dt;
  b.calm += dt;
  b.spam = Math.max(0, b.spam - dt * 1.2);

  // putka: teleport once the screen is black
  if (b.putka) {
    if (!b.putka.applied && (!s.blackout || s.blackout.t >= BLACKOUT_FADE)) {
      b.putka.applied = true;
      wakeAtPoliceStation(s, w);
    }
    if (b.putka.applied && !s.blackout) b.putka = null;
    return !!b.putka;
  }

  // (police) being booked: cuffed, walked to the van, fined, released
  if ((s as SimState & { wanted?: WantedState }).wanted?.bust) return stepBust(s, w, dt);

  // (barfight) carried out by the bouncer
  if (b.eject) {
    if (stepEject(s, w, b, dt)) return true;
  }

  stepStance(s, w, b, dt); // (fight2) guard, dodge, stun / grace / groggy timers

  if (b.swing) {
    const sw = b.swing;
    const before = sw.t;
    sw.t += dt;
    const yaw = s.interior && p.mode === "inside" ? s.interior.yaw : p.yaw; // (barfight) indoors the facing lives in s.interior
    // (fight2) closing the gap during the wind-up (hit magnetism): the stance step the pose shows
    if (sw.step && before < sw.hitAt) stepAlong(s, w, -Math.sin(yaw), -Math.cos(yaw), (sw.step * Math.min(dt, sw.hitAt - before)) / Math.max(0.05, sw.hitAt));
    if (before < sw.hitAt && sw.t >= sw.hitAt) {
      b.strikeSeq++;
      b.strikeKind = sw.kind;
      b.strikeMiss = sw.miss;
      b.strikeMove = sw.move ?? DEFAULT_MOVE[sw.kind]; // (fight2)
      // a small lunge ((fight2) per move: a dropkick throws the whole body forward)
      const lunge = sw.move ? MOVES[sw.move].lunge : sw.kind === "haymaker" ? 2.2 : sw.kind === "shove" ? 1.6 : 1.1;
      p.vx += -Math.sin(yaw) * lunge;
      p.vz += -Math.cos(yaw) * lunge;
    }
    if (sw.t >= sw.dur) {
      b.swing = null;
      b.sinceSwing = 0;
      if (sw.fell && b.downT <= 0) {
        const dk = sw.move === "dropkick"; // (fight2) a dropkick always ends on the ground; a miss lands harder
        b.downT = b.downTotal = dk ? (sw.hit ? 1.3 : 1.9) : 1.7;
        b.downBack = dk ? true : rand(s) < 0.5;
        b.downHands = false;
        b.dignity = clamp(b.dignity - (dk && sw.hit ? 2 : 6), 0, 100);
        if (!dk || !sw.hit)
          toast(
            s,
            dk
              ? "Dropkick! Into thin air. You land flat on your back."
              : sw.move && isKick(sw.move)
                ? "The kick finds nothing. Your other leg disagrees with the plan and down you go."
                : p.mode === "inside"
                  ? "Haymaker! It misses everything. You sit down on the sticky floor."
                  : pick(s, SPIN_FALL),
            "drunk",
          );
      }
    }
  } else b.sinceSwing = (b.sinceSwing ?? 9) + dt;

  // heat cools down (sim/wanted.ts): not while the poliisi can see you; faster running away / indoors
  if (b.heat > 0) b.heat = Math.max(0, b.heat - coolRate(s, b) * dt);

  if (b.downT > 0) {
    b.downT -= dt;
    // momentum carries the body on along the snow (sim/fall.ts friction), then it lies still
    if (p.mode === "inside")
      slideInside(s, w, dt); // (barfight) across the bar floor
    else slideBody(s, w, dt, Math.max(0, b.downTotal - b.downT) + 0.6, false);
    p.speed = Math.hypot(p.vx, p.vz);
    if (b.downT <= 0) {
      b.downT = 0;
      b.grace = GETUP_GRACE; // (fight2) back on your feet: a moment before anyone can floor you again
      // (no "you get up" message: the get-up animation says it)
    }
    return true;
  }
  return false;
}

/** (fight2) Guard / dodge / stun bookkeeping each tick. */
function stepStance(s: SimState, w: SimWorld, b: BrawlState, dt: number): void {
  const p = s.player;
  if (b.guardBroken) b.guardBroken = Math.max(0, b.guardBroken - dt);
  if (b.grace) b.grace = Math.max(0, b.grace - dt);
  if (b.dodgeCd) b.dodgeCd = Math.max(0, b.dodgeCd - dt);
  if (b.stunRecent) b.stunRecent = Math.max(0, b.stunRecent - dt * 0.45);
  if (b.groggy) {
    b.groggy = Math.max(0, b.groggy - dt * 0.05);
    if (b.groggy > 0.45 && b.downT <= 0) p.wobble = Math.max(p.wobble ?? 0, Math.min(1, (b.groggy - 0.45) * 2));
  }
  if (b.react) {
    b.react.t += dt;
    if (b.react.t > 0.8) b.react = null;
  }
  const canGuard =
    !!b.guardHeld &&
    !b.swing &&
    b.downT <= 0 &&
    !b.eject &&
    !b.dodge &&
    (b.guardBroken ?? 0) <= 0 &&
    (p.mode === "walk" || p.mode === "ski" || p.mode === "inside");
  const g = b.guard ?? 0;
  b.guard = canGuard ? Math.min(1, g + dt / GUARD_RAISE) : Math.max(0, g - dt / 0.15);
  if (b.dodge) {
    const d = b.dodge;
    const t0 = d.t;
    d.t += dt;
    // ~0.8 m, fast out then settling
    const f = (u: number) => 1 - (1 - Math.min(1, u / DODGE_T)) ** 3;
    if (b.downT <= 0) stepAlong(s, w, d.dx, d.dz, 0.8 * (f(d.t) - f(t0)));
    if (d.t >= DODGE_T) b.dodge = null;
  }
}

/** (fight2) Move the player `dist` m along (dx, dz), outdoors or inside, stopping at walls. */
function stepAlong(s: SimState, w: SimWorld, dx: number, dz: number, dist: number): void {
  if (!(dist > 0) || !Number.isFinite(dx + dz)) return;
  const p = s.player;
  if (p.mode === "inside") {
    const it = s.interior;
    const iw = it ? (w.interior?.(it.id) ?? null) : null;
    if (!it || !iw) return;
    const pos = { x: it.x + dx * dist, y: it.y, z: it.z + dz * dist };
    if (iw.collide(pos, 0.35) && !Number.isFinite(pos.x + pos.z)) return;
    it.x = pos.x;
    it.z = pos.z;
    it.y = iw.floorAt(it.x, it.z);
    return;
  }
  const pos = { x: p.x + dx * dist, y: p.y, z: p.z + dz * dist };
  w.collide(pos, 0.4, onStairs(p) ? p.y : undefined);
  if (!Number.isFinite(pos.x + pos.z)) return;
  p.x = pos.x;
  p.z = pos.z;
}

/** (barfight) Knocked down indoors: slide across the floor (wooden floor friction, walls stop you). */
function slideInside(s: SimState, w: SimWorld, dt: number): void {
  const p = s.player;
  const it = s.interior;
  const iw = it ? (w.interior?.(it.id) ?? null) : null;
  if (!it || !iw) {
    p.vx = p.vz = 0;
    return;
  }
  let v = Math.hypot(p.vx, p.vz);
  if (v > 1e-4) {
    const nv = Math.max(0, v - 6 * dt);
    p.vx *= nv / v;
    p.vz *= nv / v;
    v = nv;
  }
  if (!Number.isFinite(p.vx + p.vz)) p.vx = p.vz = 0;
  const pos = { x: it.x + p.vx * dt, y: it.y, z: it.z + p.vz * dt };
  if (iw.collide(pos, 0.35)) {
    p.vx *= 0.3;
    p.vz *= 0.3;
  }
  if (Number.isFinite(pos.x + pos.z)) {
    it.x = pos.x;
    it.z = pos.z;
  }
  it.y = iw.floorAt(it.x, it.z);
  p.stumbleX = p.stumbleZ = 0;
  p.speed = 0;
}

/** (barfight) Being carried to the door. Returns true while it lasts (no other movement). */
function stepEject(s: SimState, w: SimWorld, b: BrawlState, dt: number): boolean {
  const p = s.player;
  const e = b.eject!;
  const it = s.interior;
  const iw = it ? (w.interior?.(it.id) ?? null) : null;
  if (!it || !iw || p.mode !== "inside" || it.id !== e.id) {
    b.eject = null;
    return false;
  }
  e.t += dt;
  // the bouncer marches you to the entrance (straight through: people get out of the way of a bouncer)
  const dx = iw.spawn.x - it.x,
    dz = iw.spawn.z - it.z;
  const d = Math.hypot(dx, dz);
  const sp = e.t < 0.5 ? 0.5 : 2.6;
  if (d > 0.05) {
    const k = Math.min(1, (sp * dt) / d);
    it.x += dx * k;
    it.z += dz * k;
    it.yaw = Math.atan2(dx, dz); // carried backwards over the shoulder, facing where you came from
  }
  it.y = iw.floorAt(it.x, it.z);
  it.seat = -1;
  p.vx = p.vz = p.speed = 0;
  if (d < 0.25 || e.t > 9) throwOut(s, w, b, iw);
  return true;
}

/** (barfight) Out of the door, face first into the snow; the door stays shut for a while. */
function throwOut(s: SimState, w: SimWorld, b: BrawlState, iw: InteriorWorld): void {
  const p = s.player;
  const st = s.stats;
  const id = b.eject?.id.split(":")[0] ?? "";
  const why = b.eject?.why ? ` ${b.eject.why}` : ""; // (barfix) say why
  const v = w.features.venues.find((q) => q.id === id);
  b.eject = null;
  b.swing = null;
  if (s.crime?.weapon) s.crime.weapon = null; // the bouncer keeps the furniture
  p.mode = "walk";
  p.venueId = null;
  s.interior = null;
  const yaw = iw.door.yaw;
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw);
  const pos = { x: iw.door.x + fx * 1.4, y: 0, z: iw.door.z + fz * 1.4 };
  w.collide(pos, 0.4);
  if (Number.isFinite(pos.x + pos.z)) {
    p.x = pos.x;
    p.z = pos.z;
  }
  p.y = w.heightAt(p.x, p.z);
  // thrown: a few metres of flying / sliding into the snow, face down, head first
  p.vx = fx * 4.2;
  p.vz = fz * 4.2;
  p.vy = 0;
  p.yaw = yaw; // flying away from the door, face first
  p.stumbleX = p.stumbleZ = 0;
  b.downT = b.downTotal = 2.2;
  b.downBack = false;
  b.downHands = false;
  b.calm = 0;
  b.dignity = clamp(b.dignity - 12, 0, 100);
  st.fun += 3; // a story
  if (id) {
    b.barOut ??= {};
    b.barOut[id] = s.time + THROWN_OUT_MINUTES;
    b.bans[id] = Math.max(b.bans[id] ?? 0, s.time + BAN_MINUTES);
  }
  if (b.barBad) {
    // someone was knocked out / a weapon came out: the staff call the poliisi
    addHeat(s, 0, "a bar fight");
    b.heat = Math.max(b.heat, POLICE_HEAT + 2);
  } else addHeat(s, 6, "a bar fight");
  b.barBad = false;
  toast(s, `Thrown out of ${v?.name ?? "the bar"}${why}. ${pick(s, THROWN)}`, "bad"); // (barfix) why
}

const THROWN = ["Face first into the snowbank.", "The snow breaks your fall. Mostly.", "Not welcome back tonight."];

/**
 * Caught. (police) Nothing happens off-screen any more: the arrest starts a bust (sim/wanted.ts BustState)
 * that plays out in the world: cuffed, walked to the van side when (vx, vz) is given (render side: the
 * officer's van, src/npc/police.ts), fined there, released next to the van. stepBust runs it.
 */
function arrest(s: SimState, w: SimWorld, vx?: number, vz?: number): void {
  const b = brawlState(s);
  const p = s.player;
  if (b.putka || p.mode === "inside") return;
  const wq = wantedOf(s);
  if (wq.bust) return;
  const level = Math.max(wq.level, b.heat >= 90 ? 3 : b.heat >= POLICE_HEAT ? 2 : 1);
  const why = wq.reason || "public brawling";
  b.swing = null;
  const fine = 100 + 100 * level + Math.min(3, wq.arrests) * 50;
  // walked over only when the van is close and you're on your own feet
  const vanOk = Number.isFinite(vx) && Number.isFinite(vz) && p.mode === "walk" && Math.hypot(vx! - p.x, vz! - p.z) < 32;
  wq.bust = { stage: "cuff", t: 0, tx: vanOk ? vx! : null, tz: vanOk ? vz! : null, fine, why, gun: ownedGuns(s).length > 0 || isGun(s.crime?.weapon?.id) };
  if (wq.phase !== "chase" && wq.phase !== "search") wq.phase = "chase"; // the officers stay until the release
  void w;
}

/** (police) Fine + talking-to, at the start of the talk (the officer says it in a bubble too). */
function bookIt(s: SimState): void {
  const b = brawlState(s);
  const st = s.stats;
  const q = wantedOf(s).bust!;
  const paid = Math.min(st.money, q.fine);
  st.money -= paid;
  q.paid = paid;
  b.knockdowns = 0;
  st.fun += 2;
  const skis = confiscateStolenSkis(s);
  toast(s, `Fined €${q.fine} for ${q.why.toLowerCase()}${paid < q.fine ? ` (€${q.fine - paid} invoiced)` : ""}.${skis ? ` ${skis}` : ""}`, "bad");
  if (st.intox >= 45) st.intox = Math.max(0, st.intox - 10);
}

/** (police) seconds per bust stage (walk: until you're beside the van, at most BUST_WALK_MAX) */
export const BUST_CUFF = 1.4;
export const BUST_TALK = 5;
export const BUST_RELEASE = 1.2;
const BUST_WALK_MAX = 16;
/** "walk" input: the officer steers you (camYaw 0: forward = -z, right = +x) */
const BUST_IN: SimInput = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };

/**
 * (police) Per-step bust: returns true while it lasts (no player control). The walk uses the normal walking
 * physics (collisions, slopes, footsteps) with the officer's hand on your shoulder as the input.
 */
function stepBust(s: SimState, w: SimWorld, dt: number): boolean {
  const wq = wantedOf(s);
  const q = wq.bust!;
  const p = s.player;
  const b = brawlState(s);
  // pulled out of it some other way (blackout, a lift, a door): book it and let go
  if (s.blackout || (p.mode !== "walk" && p.mode !== "ski" && p.mode !== "crashed")) {
    if (q.paid === undefined) bookIt(s);
    if (q.gun) confiscateGuns(s);
    clearWanted(s);
    return false;
  }
  q.t += dt;
  b.downT = 0;
  b.swing = null;
  const stand = () => {
    const k = Math.exp(-8 * dt);
    p.vx *= k;
    p.vz *= k;
    p.speed = Math.hypot(p.vx, p.vz);
  };
  switch (q.stage) {
    case "cuff":
      stand();
      if (q.t >= BUST_CUFF) {
        q.stage = q.tx !== null && p.mode === "walk" ? "walk" : "talk";
        q.t = 0;
        if (q.stage === "talk") bookIt(s);
      }
      break;
    case "walk": {
      const dx = q.tx! - p.x,
        dz = q.tz! - p.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.9 || q.t > BUST_WALK_MAX) {
        q.stage = "talk";
        q.t = 0;
        bookIt(s);
        stand();
        break;
      }
      BUST_IN.right = dx / d;
      BUST_IN.forward = -dz / d;
      stepWalk(s, BUST_IN, w, dt);
      // a brisk escort, not a sprint (the walk step sets the pace; just never faster than this)
      const sp = Math.hypot(p.vx, p.vz);
      if (sp > 2.2) {
        p.vx *= 2.2 / sp;
        p.vz *= 2.2 / sp;
      }
      p.speed = Math.min(p.speed, 2.2);
      break;
    }
    case "talk":
      stand();
      // the officer takes the gun off you halfway through the talk (render side: a reach + a bubble)
      if (q.gun && q.t >= BUST_TALK * 0.5 && q.t - dt < BUST_TALK * 0.5) confiscateGuns(s);
      if (q.t >= BUST_TALK) {
        q.stage = "release";
        q.t = 0;
      }
      break;
    case "release":
      stand();
      if (q.t >= BUST_RELEASE) {
        if (q.gun) confiscateGuns(s); // (no-op if already taken)
        clearWanted(s);
        return false;
      }
      break;
  }
  return true;
}

function wakeAtPoliceStation(s: SimState, w: SimWorld): void {
  const b = brawlState(s);
  const p = s.player;
  const st = s.stats;
  // the night passes: wake up at 08:00 next morning (or this morning if it's after midnight)
  const h = hourOfDay(s);
  let target = (day(s) - 1) * 1440 + 8 * 60;
  if (h >= 4) target += 1440;
  if (!s.clockShared) s.time = Math.max(s.time, target); // (clock) online: no skip, the world clock is shared
  st.hangover = clamp(st.intox * 1.1 + st.hangover * 0.3 + 25, 0, 100);
  st.intox = 0;
  st.energy = clamp(70 - st.hangover * 0.3, 10, 100);
  st.warmth = 95;
  const paid = Math.min(st.money, 120);
  st.money -= paid;
  st.fun += 8; // a story for the group chat
  b.heat = 0;
  b.knockdowns = 0;
  b.dignity = clamp(b.dignity - 15, 0, 100);
  b.bans = {};
  // "police station door": the edge of the village centre, facing the street
  const at = policeDoor(w);
  p.x = at.x;
  p.z = at.z;
  p.y = w.heightAt(p.x, p.z);
  p.yaw = at.yaw;
  p.mode = "walk";
  p.vx = p.vy = p.vz = 0;
  p.liftId = null;
  p.venueId = null;
  s.interior = null;
  toast(
    s,
    s.clockShared
      ? "A few hours in the putka, or so it felt. The cell had better heating than your hotel."
      : "You spent the night in the putka. The cell had better heating than your hotel.",
    "drunk",
  ); // (clock)
  if (paid > 0) toast(s, `Release paperwork, breakfast and "administrative costs": €${paid}.`, "bad");
}

/** A deterministic spot that stands in for the police station door. */
export function policeDoor(w: SimWorld): { x: number; z: number; yaw: number } {
  const f = w.features;
  const sp = f.spawns.find((q) => q.id === "village") ?? f.spawns[0] ?? { x: 0, z: 0 };
  // pick the venue door furthest from the slope side within the village, else the spawn
  let x = sp.x - 40;
  let z = sp.z + 35;
  for (let i = 0; i < 12; i++) {
    const pos = { x, y: 0, z };
    if (!w.collide(pos, 0.6)) break;
    x += 4;
    z -= 3;
  }
  return { x, z, yaw: Math.atan2(-(sp.x - x), -(sp.z - z)) };
}

const KNOCKED = [
  "You get flattened into the snow.",
  "Your face meets Lapland. Lapland wins.",
  "Down you go. The snow is very soft and very cold.",
  "The sky spins for a moment. Above you: actual stars, and a lot of cold air.",
];
/** (barfight) */
const KNOCKED_IN = [
  "You end up on the sticky floor, looking at the underside of a table.",
  "Down you go. The floor smells of beer and regret.",
  "Lights out for a second. Somebody's still cheering.",
];
const SPIN_FALL = [
  "You swing so hard you spin around and fall over. Nobody even touched you.",
  "Haymaker! It misses everything, including the planet. You sit down in the snow.",
];
