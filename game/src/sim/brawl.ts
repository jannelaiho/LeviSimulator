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
import { WEAPONS } from "../combat/weapons";
import { clamp, day, hourOfDay, pick, rand, toast } from "./state";
import type { InteriorWorld, SimInput, SimState, SimWorld } from "./types";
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
  /** (barfight) being carried out of a bar by the bouncer: interior id + seconds carried */
  eject?: { id: string; t: number } | null;
  /** (barfight) thrown out: venue id -> game minute when the door lets you back in */
  barOut?: Record<string, number>;
  /** (barfight) this bar fight got serious (someone knocked out / a weapon used): the poliisi get a call */
  barBad?: boolean;
}

export type BrawlCommand =
  | { a: "swing"; kind: SwingKind }
  /** the renderer resolved a strike: hit / knockdown / the venue it happened next to */
  | { a: "landed"; hit: boolean; knockedDown: boolean; deer: boolean; venueId: string | null; venueName: string | null; indoor?: boolean; weapon?: boolean }
  /** (barfight) the bouncer has hold of you: carried to the door and thrown out into the snow */
  | { a: "eject" }
  /** an NPC hit the player */
  | { a: "getHit"; strength: number; dx: number; dz: number; by: string; text: string }
  | { a: "police"; coming: boolean }
  /** (police) caught: (vx, vz) = beside the officers' van (you're walked there and booked; omit = on the spot) */
  | { a: "arrested"; vx?: number; vz?: number };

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
      if (((p.mode !== "walk" && p.mode !== "ski") && !fightIndoors(s, w)) || b.downT > 0 || b.swing || b.putka || b.eject) return;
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
      if (c.indoor) {
        // (barfight) a scuffle in a bar is the bouncer's business; a knockout or a weapon is the poliisi's
        if (c.knockedDown || c.weapon) b.barBad = true;
        if (c.knockedDown) addHeat(s, 10, "a bar fight");
        st.fun += c.knockedDown ? 5 : k === "shove" ? 1 : 2;
        if (c.knockedDown) b.knockdowns++;
        if (c.venueId) b.bans[c.venueId] = s.time + BAN_MINUTES; // (the bartender's shout says it; no toast)
        break;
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
      if (b.putka || b.downT > 0 || b.eject || p.mode === "lift" || (p.mode === "inside" && !fightVenue(s, w))) return;
      if (s.interior && s.interior.seat >= 0) s.interior.seat = -1; // (barfight) knocked off the bar stool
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
        if (s.interior) s.interior.yaw = p.yaw; // (barfight) the indoor figure lies the same way
        if (c.by === "bouncer") st.warmth = clamp(st.warmth - 12, 0, 100);
        const text = c.text || pick(s, p.mode === "inside" ? KNOCKED_IN : KNOCKED); // (barfight) indoor lines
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
      b.eject = { id: s.interior!.id, t: 0 };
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
      const yaw = s.interior && p.mode === "inside" ? s.interior.yaw : p.yaw; // (barfight) indoors the facing lives in s.interior
      p.vx += -Math.sin(yaw) * lunge;
      p.vz += -Math.cos(yaw) * lunge;
    }
    if (sw.t >= sw.dur) {
      b.swing = null;
      if (sw.fell && b.downT <= 0) {
        b.downT = b.downTotal = 2.2;
        b.downBack = rand(s) < 0.5;
        b.downHands = false;
        b.dignity = clamp(b.dignity - 6, 0, 100);
        toast(s, p.mode === "inside" ? "Haymaker! It misses everything. You sit down on the sticky floor." : pick(s, SPIN_FALL), "drunk");
      }
    }
  }

  // heat cools down (sim/wanted.ts): not while the poliisi can see you; faster running away / indoors
  if (b.heat > 0) b.heat = Math.max(0, b.heat - coolRate(s, b) * dt);

  if (b.downT > 0) {
    b.downT -= dt;
    // momentum carries the body on along the snow (sim/fall.ts friction), then it lies still
    if (p.mode === "inside") slideInside(s, w, dt); // (barfight) across the bar floor
    else slideBody(s, w, dt, Math.max(0, b.downTotal - b.downT) + 0.6, false);
    p.speed = Math.hypot(p.vx, p.vz);
    if (b.downT <= 0) {
      b.downT = 0;
      // (no "you get up" message: the get-up animation says it)
    }
    return true;
  }
  return false;
}

/** (barfight) Knocked down indoors: slide across the floor (wooden floor friction, walls stop you). */
function slideInside(s: SimState, w: SimWorld, dt: number): void {
  const p = s.player;
  const it = s.interior;
  const iw = it ? w.interior?.(it.id) ?? null : null;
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
  const iw = it ? w.interior?.(it.id) ?? null : null;
  if (!it || !iw || p.mode !== "inside" || it.id !== e.id) {
    b.eject = null;
    return false;
  }
  e.t += dt;
  // the bouncer marches you to the entrance (straight through: people get out of the way of a bouncer)
  const dx = iw.spawn.x - it.x, dz = iw.spawn.z - it.z;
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
  const v = w.features.venues.find((q) => q.id === id);
  b.eject = null;
  b.swing = null;
  if (s.crime?.weapon) s.crime.weapon = null; // the bouncer keeps the furniture
  p.mode = "walk";
  p.venueId = null;
  s.interior = null;
  const yaw = iw.door.yaw;
  const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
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
  b.downT = b.downTotal = 2.8;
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
  toast(s, `Thrown out of ${v?.name ?? "the bar"}. ${pick(s, THROWN)}`, "bad");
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
  toast(s, `Fined €${q.fine} for ${q.why.toLowerCase()}${paid < q.fine ? ` (€${q.fine - paid} invoiced)` : ""}.`, "bad");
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
      const dx = q.tx! - p.x, dz = q.tz! - p.z;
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
  toast(s, s.clockShared ? "A few hours in the putka, or so it felt. The cell had better heating than your hotel." : "You spent the night in the putka. The cell had better heating than your hotel.", "drunk"); // (clock)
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
