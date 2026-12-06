/**
 * The "wanted" level: one GTA-lite poliisi interest shared by brawls, drunk driving, theft and
 * hit-and-runs. Plain TS over SimState; no three.js.
 *
 * Backing value: BrawlState.heat (0..100, sim/brawl.ts) so old saves and existing writers keep working.
 * DriveState.heat (sim/vehicle.ts, sim/impacts.ts) is bridged in: anything added to it also raises the
 * wanted heat. Stars: ★ disturbance (heat >= 25), ★★ the poliisi come (heat >= POLICE_HEAT),
 * ★★★ heat >= 90 or an escalation (ran from the poliisi, hit an officer, stole the poliisi van).
 *
 * Pursuers (on-foot officers rendered by src/npc/police.ts, the sim-side drive pursuit in vehicle.ts)
 * call seen() whenever they can see the player. Not seen for SEARCH_AT seconds -> "search", then they
 * give up ("lost"). Getting caught goes through the existing arrest (sim/brawl.ts) / resolveStop (vehicle.ts).
 */
import { POLICE_HEAT, brawlState, type BrawlState } from "./brawl";
import { clamp, hourOfDay, pick, rand, toast } from "./state";
import type { SimState, SimWorld } from "./types";
import {
  WITNESS_DELAY,
  WITNESS_ERR,
  crimeScene,
  enteredDoor,
  newIntel,
  report,
  searchFor,
  seeing,
  sighted,
  sightRange,
  tickIntel,
  type Intel,
} from "./policeIntel"; // (policeintel)
import { wx } from "../weather/state"; // (policeintel) blizzard / daylight for the view range

export type WantedPhase = "none" | "chase" | "search" | "lost";

export interface WantedState {
  phase: WantedPhase;
  /** pursuit level latched while chasing / searching (0..3) */
  level: number;
  /** seconds since a pursuer last saw the player */
  unseen: number;
  /** last known position */
  lx: number;
  lz: number;
  /** seconds in the current phase */
  t: number;
  /** what the poliisi want you for (latest reason) */
  reason: string;
  /** drive heat value already bridged in */
  driveHeat: number;
  msgCd: number;
  /** "the cops won't ride the lift" toast shown this pursuit */
  liftMsg: boolean;
  /** drive pursuit -> foot pursuit: where the poliisi car stopped (render side consumes it) */
  handoff: { x: number; z: number; yaw: number } | null;
  /** lifetime arrests (bigger fines for regulars) */
  arrests: number;
  /** a pursuer has seen the player this pursuit (until then the van is still driving to the call) */
  spotted?: boolean;
  /** the officers just want a word (they walk up and talk, src/player/policeTalk.ts); false = a real chase */
  talk?: boolean;
  /** (police) an arrest being played out in the world (sim/brawl.ts stepBust); the pursuit stays on until it ends */
  bust?: BustState | null;
  /** (policeintel) what they know (sim/policeIntel.ts): LKP, last sighting, reports on their way, the door they saw you take */
  intel?: Intel;
  /** (policeintel) current view range (m) for spotting you, refreshed every ~0.5 s; seconds to the next refresh */
  seeR?: number;
  rangeT?: number;
  /** (policeintel) were inside last tick (detects going in through a door) */
  inDoor?: boolean;
}

/**
 * (police) The booking after an arrest, played out where you stand instead of a cut: cuffed ("cuff"), walked
 * to the side of the poliisi van ("walk", only when it's close), the talk + fine ("talk"), cuffs off
 * ("release"). The player has no control meanwhile; the officers (src/npc/police.ts) hold on to you.
 */
export interface BustState {
  stage: "cuff" | "walk" | "talk" | "release";
  /** seconds in the stage */
  t: number;
  /** where you're walked to (beside the van); null = booked on the spot */
  tx: number | null;
  tz: number | null;
  /** € fine (charged when the talk starts) and what for */
  fine: number;
  why: string;
  /** charged already / the part that got invoiced */
  paid?: number;
  /** had a gun on them: the officer takes it during the talk */
  gun?: boolean;
}

/** Heat at which the wanted level reaches one / three stars. */
export const STAR1_HEAT = 25;
export const STAR3_HEAT = 90;
/** unseen seconds before the chase turns into a search ((policeintel) was 12: they head for the LKP first, then sweep) */
export const SEARCH_AT = 6;
// (policeintel) how long they search before giving up, per level: sim/policeIntel.ts SEARCH_FOR / searchFor

/** (policeintel) the knowledge model of the pursuit (created on demand; old saves lack it) */
export function intelOf(w: WantedState): Intel {
  return (w.intel ??= newIntel(w.lx, w.lz));
}

/** (policeintel) a pursuer can see the player right now (a sighting within policeIntel SEE_GRACE s) */
export function policeSee(s: SimState): boolean {
  const w = (s as SimState & { wanted?: WantedState }).wanted;
  return !!w && !!w.intel && seeing(w.intel);
}

/**
 * (policeintel) A noise the poliisi may hear about (gunshot, firecracker, horn, crash) at (x, z): during a pursuit
 * they don't currently have eyes on, a rough position arrives a moment later. `err` = how vague (m).
 */
export function policeNoise(s: SimState, x: number, z: number, err = 20): void {
  const w = (s as SimState & { wanted?: WantedState }).wanted;
  if (!w || (w.phase !== "chase" && w.phase !== "search")) return;
  const it = intelOf(w);
  if (seeing(it)) return;
  report(it, "noise", x, z, err * (0.4 + 0.6 * rand(s)), rand(s) * Math.PI * 2, 0.8 + rand(s));
}

export function wantedOf(s: SimState): WantedState {
  const q = s as SimState & { wanted?: WantedState };
  if (!q.wanted) {
    q.wanted = {
      phase: "none",
      level: 0,
      unseen: 0,
      lx: s.player.x,
      lz: s.player.z,
      t: 0,
      reason: "",
      driveHeat: 0,
      msgCd: 0,
      liftMsg: false,
      handoff: null,
      arrests: 0,
    };
  }
  return q.wanted;
}

/** The poliisi are a side show: everything heats up at half speed, so they turn up rarely. */
const HEAT_SCALE = 0.3;

function heatStars(h: number): number {
  return h >= STAR3_HEAT ? 3 : h >= POLICE_HEAT ? 2 : h >= STAR1_HEAT ? 1 : 0;
}

/** Wanted stars 0..3 (what the HUD shows). */
export function wantedStars(s: SimState): number {
  const h = s.brawl?.heat ?? 0;
  const w = (s as SimState & { wanted?: WantedState }).wanted;
  const n = heatStars(h);
  return w && (w.phase === "chase" || w.phase === "search") ? Math.max(n, w.level) : n;
}

/** Is a pursuit on (chase or search)? */
export function pursuitActive(s: SimState): boolean {
  const w = (s as SimState & { wanted?: WantedState }).wanted;
  return !!w && (w.phase === "chase" || w.phase === "search");
}

function driveHeatOf(s: SimState): { heat: number } | null {
  return (s as SimState & { drive?: { heat: number } }).drive ?? null;
}

/**
 * THE way to make the poliisi more interested. amount ~ 5 (minor) .. 25 (hit-and-run) .. 100 (stole
 * their van). driving = also raise DriveState.heat (traffic stops get likelier), without double counting.
 */
export function addHeat(s: SimState, amount: number, reason?: string, driving = false): void {
  raise(s, amount, reason, driving);
}

function raise(s: SimState, amount: number, reason: string | undefined, bumpDrive: boolean): void {
  const b = brawlState(s);
  const w = wantedOf(s);
  const before = heatStars(b.heat);
  b.heat = clamp(b.heat + amount * HEAT_SCALE, 0, 100);
  if (reason) w.reason = reason;
  // (policeintel) the call: a new case starts at the crime scene; mid-pursuit (and out of their sight) a witness
  // phones it in a few seconds later, a few metres off
  if (amount > 0) {
    const it = intelOf(w);
    if (w.phase === "chase" || w.phase === "search") {
      if (!seeing(it)) {
        const err = WITNESS_ERR[0] + rand(s) * (WITNESS_ERR[1] - WITNESS_ERR[0]);
        report(it, "witness", s.player.x, s.player.z, err, rand(s) * Math.PI * 2, WITNESS_DELAY[0] + rand(s) * (WITNESS_DELAY[1] - WITNESS_DELAY[0]));
      }
    } else crimeScene(it, s.player.x, s.player.z);
  }
  const d = driveHeatOf(s);
  if (d && amount > 0 && bumpDrive) {
    d.heat = clamp(d.heat + amount, 0, 100);
    w.driveHeat = d.heat;
  }
  if (w.phase === "chase" || w.phase === "search") {
    w.level = Math.max(w.level, heatStars(b.heat));
    if (amount >= 4 && w.talk) w.talk = false; // still fighting while they walk over: no more Mr. Nice Poliisi
    // (policeintel) crimes in the middle of a search: the witness call (above) brings them over (tickWanted)
  } else if (heatStars(b.heat) === 1 && before === 0 && w.msgCd <= 0) {
    w.msgCd = 12;
    toast(s, `★ Someone is on the phone, pointing at you${reason ? ` (${reason})` : ""}. Probably not ordering a taxi.`, "bad");
  }
}

/** Straight to ★★★: ran from the poliisi, punched an officer, stole the poliisi van… */
export function escalate(s: SimState, reason: string, text?: string): void {
  const b = brawlState(s);
  const w = wantedOf(s);
  const was = wantedStars(s);
  b.heat = 100;
  b.calm = 0;
  w.reason = reason;
  w.talk = false;
  if (w.phase === "chase" || w.phase === "search") {
    w.level = 3;
    w.unseen = Math.min(w.unseen, 2);
  }
  if (was < 3) toast(s, text ?? `★★★ ${reason}! Every poliisi in Kittilä municipality (all of them) wants a word.`, "bad");
}

/** A pursuer can see the player at (x, z). */
export function seen(s: SimState, x: number, z: number): void {
  const w = wantedOf(s);
  sighted(intelOf(w), x, z); // (policeintel)
  w.lx = x;
  w.lz = z;
  if (w.phase === "search") {
    w.phase = "chase";
    w.t = 0;
    toast(s, pick(s, SPOTTED), "bad");
  }
  w.unseen = 0;
  w.spotted = true;
}

/** Drive pursuit ended with the player running off on foot: officers get out where the car stopped. */
export function fledOnFoot(s: SimState, x: number, z: number, yaw: number): void {
  const w = wantedOf(s);
  w.handoff = { x, z, yaw };
  escalate(s, "Ran from the poliisi", '★★★ You bail out and run! "SEIS! POLIISI!" The doors of the poliisi car fly open.');
  startChase(s);
  w.level = 3;
  seen(s, s.player.x, s.player.z);
}

/** Arrested / fined: the slate is wiped (callers apply the fine / putka). */
export function clearWanted(s: SimState): void {
  const w = wantedOf(s);
  const b = brawlState(s);
  w.phase = "none";
  w.level = 0;
  w.unseen = 0;
  w.t = 0;
  w.handoff = null;
  w.liftMsg = false;
  w.bust = null; // (police)
  w.arrests++;
  b.heat = 0;
  b.policeComing = false;
  const d = driveHeatOf(s);
  if (d) {
    d.heat = 0;
    w.driveHeat = 0;
  }
}

function startChase(s: SimState): void {
  const w = wantedOf(s);
  const b = brawlState(s);
  if (w.phase === "chase" || w.phase === "search") return;
  w.phase = "chase";
  w.t = 0;
  w.unseen = 0;
  // (policeintel) they head for where the call said (the crime scene / the latest report), not where you are now
  const it = intelOf(w);
  w.lx = it.x;
  w.lz = it.z;
  w.liftMsg = false;
  w.spotted = false;
  w.level = Math.max(2, heatStars(b.heat));
  // most of the time they just want a word (not at ★★★, not while driving)
  w.talk = w.level < 3 && s.player.mode !== "drive" && rand(s) < 0.75;
  b.policeComing = true;
}

/**
 * Heat cooling rate (per second), replaces the old brawl cooling: no cooling while they can see you,
 * slow while they search, the old rules otherwise (faster running away, much faster indoors).
 */
export function coolRate(s: SimState, b: BrawlState): number {
  const w = (s as SimState & { wanted?: WantedState }).wanted;
  const p = s.player;
  if (w && w.phase === "chase") return w.unseen < 3 ? 0 : 0.4;
  if (w && w.phase === "search") return p.mode === "inside" ? 2.5 : 1.2;
  let rate = b.calm > 6 ? 0.9 : 0.15;
  if (p.mode === "inside") rate = 6;
  else if (p.speed > 4.5 && b.calm > 2) rate += 1.6;
  return rate;
}

/** Per-step update (called from stepBrawl). */
export function tickWanted(s: SimState, w0: SimWorld, dt: number): void {
  const q = s as SimState & { wanted?: WantedState };
  const d = driveHeatOf(s);
  // nothing going on and nothing to bridge: stay cheap (and don't create state)
  if (!q.wanted && !(s.brawl && s.brawl.heat > 0) && !(d && d.heat > 0)) return;
  const w = wantedOf(s);
  const b = brawlState(s);
  const p = s.player;
  w.msgCd -= dt;
  w.t += dt;

  // bridge: heat added straight to DriveState.heat (hit-and-runs, smashed props…) counts too
  if (d) {
    if (d.heat > w.driveHeat + 0.01) {
      const delta = d.heat - w.driveHeat;
      w.driveHeat = d.heat;
      raise(s, delta, "reckless driving", false);
    } else w.driveHeat = d.heat; // it cools on its own
  }

  // (policeintel) knowledge: reports arriving, the LKP, the view range, seen going in through a door
  const it = intelOf(w);
  if (tickIntel(it, dt) && w.phase === "search") {
    w.unseen = Math.min(w.unseen, SEARCH_AT); // a fresh lead: the search starts over there
    w.t = 0;
  }
  w.lx = it.x;
  w.lz = it.z;
  w.rangeT = (w.rangeT ?? 0) - dt;
  if (w.rangeT <= 0 || w.seeR === undefined) {
    w.rangeT = 0.5;
    const h = hourOfDay(s),
      rise = 10 - 4.5 * wx.dayLen,
      set = 14 + 7 * wx.dayLen;
    w.seeR = sightRange({
      night: h < rise || h > set,
      blizzard: wx.kind === "blizzard" ? wx.k : 0,
      driving: p.mode === "drive",
      piste: (p.mode === "ski" || p.mode === "walk") && !w0.isOnRoad(p.x, p.z) && !!w0.pisteAt(p.x, p.z),
    });
  }
  const inside = p.mode === "inside";
  if (inside && !w.inDoor && (w.phase === "chase" || w.phase === "search")) {
    const id = p.venueId ?? s.interior?.id.split(":")[0] ?? null;
    const v = id ? w0.features.venues.find((q) => q.id === id) : null;
    if (v && enteredDoor(it, v.id, v.door[0], v.door[1])) {
      w.lx = it.x;
      w.lz = it.z;
    }
  }
  w.inDoor = inside;

  const busy = !!b.putka || !!s.blackout;
  if (w.bust) return; // (police) being booked: the pursuit is frozen until the release (sim/brawl.ts stepBust)
  switch (w.phase) {
    case "none":
    case "lost":
      if (w.phase === "lost" && w.t > 6) {
        w.phase = "none";
        w.t = 0;
      }
      if (!busy && p.mode !== "inside" && heatStars(b.heat) >= 2) {
        startChase(s);
        if (w.talk)
          toast(
            s,
            `★★ A poliisi van pulls up${w.reason ? ` (${w.reason})` : ""}. Two officers stroll over. They look like they just want a word. (Or run…)`,
            "bad",
          );
        else
          toast(
            s,
            p.mode === "drive"
              ? `★★ NII-NAU NII-NAU! The poliisi are after you${w.reason ? ` (${w.reason})` : ""}. Lose them — or pull over and face the music.`
              : `★★ NII-NAU NII-NAU! A poliisi van is coming${w.reason ? ` (${w.reason})` : ""}. Run, hide indoors, or ride a lift up the fell.`,
            "bad",
          );
      }
      break;
    case "chase":
    case "search": {
      if (busy) break;
      // can't be seen inside / on a lift; hiding indoors makes them give up faster, unless (policeintel) they saw you go in
      const rate = p.mode === "inside" ? (it.door ? 1 : 1.6) : 1;
      // the first ~20 s the van is still on its way to the call: they know where to look
      if (w.spotted || w.t > 20 || p.mode === "inside" || p.mode === "lift") w.unseen += dt * rate;
      if (p.mode === "lift" && !w.liftMsg) {
        w.liftMsg = true;
        toast(s, pick(s, LIFT_LINES), "good");
      }
      if (w.phase === "chase" && w.unseen > SEARCH_AT) {
        w.phase = "search";
        w.t = 0;
        toast(
          s,
          p.mode === "inside"
            ? w.level >= 3
              ? "Searching… Two officers take up position outside the door with a thermos. They can wait. Can you?"
              : "Searching… The poliisi lost sight of you. Stay put and look innocent."
            : pick(s, SEARCH_LINES),
          "info",
        );
      } else if (w.phase === "search" && w.unseen > SEARCH_AT + searchFor(w.level)) {
        // (policeintel)
        lost(s, w0);
      }
      b.policeComing = true;
      break;
    }
  }
}

function lost(s: SimState, world: SimWorld): void {
  const w = wantedOf(s);
  const b = brawlState(s);
  w.phase = "lost";
  w.t = 0;
  w.level = 0;
  w.handoff = null;
  b.heat = Math.min(b.heat, STAR1_HEAT - 5);
  b.policeComing = false;
  const d = driveHeatOf(s);
  if (d) {
    d.heat = Math.min(d.heat, 20);
    w.driveHeat = d.heat;
  }
  // flavour: the nearest named place (to where they last had you, (policeintel))
  let place = "",
    bd = 260;
  for (const v of world.features.venues) {
    const dd = Math.hypot(v.door[0] - w.lx, v.door[1] - w.lz);
    if (dd < bd && v.name) {
      bd = dd;
      place = v.name;
    }
  }
  const line = place ? pick(s, LOST_AT).replace("{place}", place) : pick(s, LOST);
  toast(s, line, "good");
  s.stats.fun += 6; // a story for the group chat
}

const SPOTTED = [
  '"SIELLÄ SE ON!" (There they are!) — they spotted you again.',
  '"Seis! Poliisi!" They found you. Run!',
  'A flashlight beam lands on your face. "Hei! Sinä siellä!"',
];
const SEARCH_LINES = [
  "Searching… The poliisi lost sight of you. Keep your head down.",
  'Searching… Somewhere behind you an officer says "Missä se on?" (Where did they go?)',
  "Searching… They are checking behind the snowbanks. You ARE the snowbank now.",
];
const LIFT_LINES = [
  "The poliisi stop at the lift gate. No lift pass, no pursuit. Rules are rules.",
  "An officer shakes a fist at your chairlift. Nobody in the Finnish police rides a lift on duty.",
  '"Ei hissillä!" The poliisi won\'t ride the lift. You wave from the chair. Bold.',
];
const LOST_AT = [
  "You lost them behind {place}. Sirkka's finest go back to their coffee.",
  'Lost them! Last seen near {place}, the poliisi file it under "tourists, again" and go for a munkki.',
  "The sirens fade somewhere past {place}. You got away with it. Probably. They know your hat.",
];
const LOST = ["You lost them. Sirkka's finest go back to their coffee.", "The poliisi give up. It's −22 °C and their thermos is waiting."];
