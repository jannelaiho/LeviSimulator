/**
 * Slapstick brawling: swings, getting knocked down, heat, the police and the putka.
 * Plain TS over SimState; no three.js. The render side (src/npc) resolves who got hit and reports
 * back with BrawlCommands; the sim owns the player's state and the consequences.
 */
import { confiscateGuns } from "./guns"; // (guns)
import { BLACKOUT_FADE } from "./stats";
import { slideBody } from "./fall";
import { WEAPONS } from "../combat/weapons";
import { clamp, day, hourOfDay, pick, rand, toast } from "./state";
import type { SimState, SimWorld } from "./types";
import { addHeat, clearWanted, coolRate, tickWanted, wantedOf } from "./wanted";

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
  swing: { kind: SwingKind; t: number; dur: number; hitAt: number; miss: boolean; fell: boolean } | null;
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
}

export type BrawlCommand =
  | { a: "swing"; kind: SwingKind }
  /** the renderer resolved a strike: hit / knockdown / the venue it happened next to */
  | { a: "landed"; hit: boolean; knockedDown: boolean; deer: boolean; venueId: string | null; venueName: string | null }
  /** an NPC hit the player */
  | { a: "getHit"; strength: number; dx: number; dz: number; by: string; text: string }
  | { a: "police"; coming: boolean }
  | { a: "arrested" };

const SWING: Record<SwingKind, { dur: number; hitAt: number; energy: number }> = {
  punch: { dur: 0.34, hitAt: 0.13, energy: 0.8 },
  haymaker: { dur: 0.85, hitAt: 0.5, energy: 2.5 },
  shove: { dur: 0.45, hitAt: 0.2, energy: 0.6 },
};

/** Heat at which the police van is called (main.ts reads this). */
export const POLICE_HEAT = 80;
export const BAN_MINUTES = 150;

export function brawlState(s: SimState): BrawlState {
  if (!s.brawl) {
    s.brawl = {
      heat: 0, dignity: 100, downT: 0, downTotal: 0, swing: null, strikeSeq: 0, strikeKind: "punch", strikeMiss: false,
      spam: 0, calm: 99, bans: {}, putka: null, policeComing: false, msgCd: 0, knockdowns: 0,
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

export function applyBrawlCommand(s: SimState, c: BrawlCommand, w: SimWorld): void {
  const b = brawlState(s);
  const p = s.player;
  const st = s.stats;
  switch (c.a) {
    case "swing": {
      if ((p.mode !== "walk" && p.mode !== "ski") || b.downT > 0 || b.swing || b.putka) return;
      const def = SWING[c.kind];
      const tired = st.energy < 8;
      const cost = def.energy * (1 + b.spam * 0.6) * (tired ? 0.5 : 1);
      st.energy = clamp(st.energy - cost, 0, 100);
      b.spam = Math.min(6, b.spam + 1);
      const drunk = st.intox / 100;
      // accuracy: drink and haymakers make you miss; exhaustion makes it worse
      let missP = drunk * 0.55 + (c.kind === "haymaker" ? 0.3 : 0) + (tired ? 0.25 : 0);
      if (c.kind === "shove") missP *= 0.5;
      const miss = rand(s) < missP;
      // balance: a drunk haymaker can spin you into the snow
      const fell = c.kind === "haymaker" && miss && rand(s) < 0.15 + drunk * 0.7;
      // an improvised weapon (sim/crime.ts) swings slower or faster than a fist
      const wpn = c.kind !== "shove" ? s.crime?.weapon?.id : undefined;
      const slow = (tired ? 1.4 : 1) * (wpn ? WEAPONS[wpn].speed : 1);
      b.swing = { kind: c.kind, t: 0, dur: def.dur * slow, hitAt: def.hitAt * slow, miss, fell };
      if (tired && b.msgCd <= 0) {
        toast(s, "Your punches have the energy of a wet mitten. Eat something.", "bad");
        b.msgCd = 8;
      }
      break;
    }
    case "landed": {
      b.calm = 0;
      if (!c.hit) return;
      const k = b.strikeKind;
      if (c.deer) {
        addHeat(s, 6, "punching a reindeer");
        st.fun += 1;
        return;
      }
      addHeat(s, (k === "haymaker" ? 13 : k === "punch" ? 8 : 4) + (c.knockedDown ? 8 : 0), "brawling");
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
      if (b.putka || b.downT > 0 || p.mode === "inside" || p.mode === "lift") return;
      const str = clamp(c.strength, 1, 3);
      const drunk = st.intox / 100;
      b.calm = 0;
      b.swing = null;
      st.energy = clamp(st.energy - 4 * str, 0, 100);
      b.dignity = clamp(b.dignity - 7 * str, 0, 100);
      st.fun += 1; // it's a story
      // drunk players go down easier
      const down = str >= 2 || rand(s) < 0.25 + drunk * 0.5 || st.energy < 10;
      // momentum from the blow (m/s): a punch rocks you back a step, a tackle / throw carries you metres;
      // an impulse on top of what you were doing: walking into a punch stops you harder, already
      // reeling away takes less; NaN-guarded
      const push = str === 3 ? 5 : str === 2 ? 3.2 : 1.7;
      const dx = Number.isFinite(c.dx) ? c.dx : 0, dz = Number.isFinite(c.dz) ? c.dz : 0;
      const along = p.vx * dx + p.vz * dz;
      const dv = clamp(push - along, push * 0.4, push * 1.4);
      p.vx += dx * dv;
      p.vz += dz * dv;
      if (!Number.isFinite(p.vx + p.vz)) p.vx = p.vz = 0;
      p.stumbleX += dx * push * 0.4;
      p.stumbleZ += dz * push * 0.4;
      if (down) {
        b.downT = b.downTotal = 2.2 + str * 0.9 + drunk * 1.5;
        // knocked backwards: on the back, head in the push direction, facing the attacker once up
        b.downBack = true;
        b.downHands = false;
        p.yaw = Math.atan2(dx, dz);
        if (c.by === "bouncer") st.warmth = clamp(st.warmth - 12, 0, 100);
        const text = c.text || pick(s, KNOCKED);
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
      arrest(s, w);
      break;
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

  if (b.swing) {
    const sw = b.swing;
    const before = sw.t;
    sw.t += dt;
    if (before < sw.hitAt && sw.t >= sw.hitAt) {
      b.strikeSeq++;
      b.strikeKind = sw.kind;
      b.strikeMiss = sw.miss;
      // a small lunge
      const lunge = sw.kind === "haymaker" ? 2.2 : sw.kind === "shove" ? 1.6 : 1.1;
      p.vx += -Math.sin(p.yaw) * lunge;
      p.vz += -Math.cos(p.yaw) * lunge;
    }
    if (sw.t >= sw.dur) {
      b.swing = null;
      if (sw.fell && b.downT <= 0) {
        b.downT = b.downTotal = 2.2;
        b.downBack = rand(s) < 0.5;
        b.downHands = false;
        b.dignity = clamp(b.dignity - 6, 0, 100);
        toast(s, pick(s, SPIN_FALL), "drunk");
      }
    }
  }

  // heat cools down (sim/wanted.ts): not while the poliisi can see you; faster running away / indoors
  if (b.heat > 0) b.heat = Math.max(0, b.heat - coolRate(s, b) * dt);

  if (b.downT > 0) {
    b.downT -= dt;
    // momentum carries the body on along the snow (sim/fall.ts friction), then it lies still
    slideBody(s, w, dt, Math.max(0, b.downTotal - b.downT) + 0.6, false);
    p.speed = Math.hypot(p.vx, p.vz);
    if (b.downT <= 0) {
      b.downT = 0;
      // (no "you get up" message: the get-up animation says it)
    }
    return true;
  }
  return false;
}

function arrest(s: SimState, w: SimWorld): void {
  const b = brawlState(s);
  const st = s.stats;
  const p = s.player;
  if (b.putka || p.mode === "inside") return;
  const wq = wantedOf(s);
  const level = Math.max(wq.level, b.heat >= 90 ? 3 : b.heat >= POLICE_HEAT ? 2 : 1);
  const why = wq.reason || "public brawling";
  b.policeComing = false;
  b.swing = null;
  b.downT = 0;
  const fine = 100 + 100 * level + Math.min(3, wq.arrests) * 50;
  const canPay = st.money >= fine;
  // Booked on the spot, never carted off (no teleport): a fine (what you can't pay is invoiced) and a talking-to.
  void canPay;
  const paid = Math.min(st.money, fine);
  st.money -= paid;
  clearWanted(s);
  b.knockdowns = 0;
  st.fun += 2;
  const drunkNote = st.intox >= 45 ? " They pour your drinks into the snow and tell you to go home." : " They suggest a sauna instead.";
  toast(s, `"Mitäs täällä tapahtuu?" A €${fine} fine for ${why.toLowerCase()}${paid < fine ? ` (€${fine - paid} invoiced)` : ""}.${drunkNote} You nod a lot.`, "bad");
  if (st.intox >= 45) st.intox = Math.max(0, st.intox - 10);
  confiscateGuns(s); // (guns) src/sim/guns.ts: every gun you own goes in the van
}

function wakeAtPoliceStation(s: SimState, w: SimWorld): void {
  const b = brawlState(s);
  const p = s.player;
  const st = s.stats;
  // the night passes: wake up at 08:00 next morning (or this morning if it's after midnight)
  const h = hourOfDay(s);
  let target = (day(s) - 1) * 1440 + 8 * 60;
  if (h >= 4) target += 1440;
  s.time = Math.max(s.time, target);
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
  toast(s, "You spent the night in the putka. The cell had better heating than your hotel.", "drunk");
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
const SPIN_FALL = [
  "You swing so hard you spin around and fall over. Nobody even touched you.",
  "Haymaker! It misses everything, including the planet. You sit down in the snow.",
];
