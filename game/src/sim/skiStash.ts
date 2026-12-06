/**
 * (skistash) Not lugging your skis around all day. Plain TS over SimState (no three.js); the render / prompt / relay
 * side is src/player/skiStash.ts.
 *
 * 1. Stash in the world: in a ski rack (bars, lift booths) or planted upright in the snow, crossed with the poles.
 *  - stash: on foot (or stopped on skis) outdoors with a pair: stats.hasSkis goes false, so you walk without them (no
 *    shoulder skis, no "Skis on", other players see you without them through the existing F.hasSkis bit). The pair's
 *    identity (XC kind, a "borrowed" rack pair) is kept in the stash and comes back with it.
 *  - fetch: E at the stash. Already carrying another pair? They swap places.
 *  - shop: any rental counter (Ski Rental, lift-base huts, hotel ski storage, ticket booths) fetches your own stashed
 *    pair for STASH_FETCH_FEE (a "borrowed" pair stays where you left it).
 *  - the stash is an optional SimState field (old saves lack it) and persists with the save as is. Stashed skis are
 *    never "borrowed" by strangers (unlike skis dropped in the snow, sim/carry.ts).
 *
 * 2. Put away (inventory): you still own them (stats.hasSkis stays true, Q puts them straight on), but on foot they
 *    are not carried on the shoulder (own avatar; other players: net/index.ts leaves F.hasSkis off while walking).
 *    A saved preference (SimState.skisAway): taking the skis off (Q), or fetching a stash, puts them away again.
 *    Only your own pair: a "borrowed" rack pair (drive.skis) is always carried.
 */
import type { SimState } from "./types";
import type { StolenSkis } from "./driveTypes";
import { toast } from "./state";

export interface SkiStash {
  x: number;
  z: number;
  yaw: number;
  /** leaning in a ski rack (else planted in the snow) */
  rack: boolean;
  /** what the pair is: its XC kind, or the "borrowed" rack pair (sim/vehicle.ts stealSkis) */
  xc?: "classic" | "skate";
  stolen?: StolenSkis | null;
}

export type SkiStashCommand =
  | { type: "skiHire"; a: "stash"; x: number; z: number; yaw: number; rack: boolean }
  | { type: "skiHire"; a: "fetchStash" }
  | { type: "skiHire"; a: "shopStash" }
  | { type: "skiHire"; a: "away"; on: boolean };

/** what a rental counter charges to fetch your stashed pair */
export const STASH_FETCH_FEE = 5;
/** E reach to the stash (m) */
export const STASH_REACH = 2.2;

type WithStash = SimState & { skiStash?: SkiStash | null; skisAway?: boolean };
export const stashOf = (s: SimState): SkiStash | null => (s as WithStash).skiStash ?? null;
const setStash = (s: SimState, v: SkiStash | null): void => void ((s as WithStash).skiStash = v);

// ---------------------------------------------------------------- put away (inventory)

/** the saved preference (old saves: off = on the shoulder) */
export const skisAwayPref = (s: SimState): boolean => !!(s as WithStash).skisAway;
/** Your own pair can be put away (owned, not the "borrowed" one). */
export const canPutAway = (s: SimState): boolean => s.stats.hasSkis && !s.drive?.skis;
/** Skis owned but put away right now (not on the shoulder). */
export const skisAway = (s: SimState): boolean => skisAwayPref(s) && canPutAway(s);

// ---------------------------------------------------------------- stash in the world

/** Can the player put their skis down right now (outdoors, on foot or standing still on skis)? */
export function canStash(s: SimState): boolean {
  const p = s.player;
  if (s.interior || !s.stats.hasSkis || s.blackout) return false;
  if ((s.brawl?.downT ?? 0) > 0) return false;
  return p.mode === "walk" || (p.mode === "ski" && !p.butt && p.speed < 0.5);
}

/** a stash label: "your skis" / "your XC skis" / the borrowed pair's name */
export function stashName(st: SkiStash): string {
  return st.stolen ? `the ${st.stolen.label}` : st.xc ? "your XC skis" : "your skis";
}

/** Take the pair currently carried / worn off the player into a stash record (hasSkis false). */
function takeOff(s: SimState, x: number, z: number, yaw: number, rack: boolean): SkiStash {
  const st = s.stats;
  const d = s.drive;
  const rec: SkiStash = { x, z, yaw, rack, xc: st.xcSkis, stolen: d?.skis ?? null };
  if (d) d.skis = null;
  st.hasSkis = false;
  st.xcSkis = undefined;
  return rec;
}

/** Put a stash record back with the player (on the shoulder, or put away: the preference decides). */
function putOn(s: SimState, rec: SkiStash): void {
  const st = s.stats;
  st.hasSkis = true;
  st.xcSkis = rec.xc;
  if (rec.stolen && s.drive) s.drive.skis = rec.stolen;
}

const whereTo = (s: SimState): string => (skisAway(s) ? "put away" : "back on your shoulder");

export function applySkiStashCommand(s: SimState, c: SkiStashCommand): void {
  const p = s.player;
  if (c.a === "away") {
    if (c.on && !canPutAway(s)) return toast(s, s.drive?.skis ? "Those aren't yours to tuck away. You carry the evidence." : "No skis to put away.", "info");
    (s as WithStash).skisAway = c.on;
    return toast(s, c.on ? "Skis put away. Hands free, shoulders happy. Q still puts them straight on." : "Skis back on your shoulder.", "info");
  }
  if (c.a === "stash") {
    if (!canStash(s)) return;
    if (!Number.isFinite(c.x) || !Number.isFinite(c.z) || Math.hypot(c.x - p.x, c.z - p.z) > 4) return;
    if (p.mode === "ski") {
      p.mode = "walk";
      p.vx = p.vy = p.vz = 0;
    }
    const old = stashOf(s);
    const rec = takeOff(s, c.x, c.z, c.yaw, c.rack);
    setStash(s, rec);
    const what = rec.stolen ? `the ${rec.stolen.label}` : "your skis";
    const msg = c.rack
      ? `You slot ${what} into the rack. Light as a feather now. (E at the rack: take them)`
      : `You plant ${what} upright in the snow, poles crossed, like a proper local. (E: take them)`;
    // one stash at a time: an older one (you stashed, then rented another pair) goes back to the rental shop
    toast(s, old ? `${msg} The pair you left earlier? The rental shop collected it.` : msg, "info");
    return;
  }
  const rec = stashOf(s);
  if (!rec) return;
  if (c.a === "fetchStash") {
    if (s.interior || (p.mode !== "walk" && p.mode !== "ski") || p.butt) return;
    if (Math.hypot(rec.x - p.x, rec.z - p.z) > STASH_REACH + 0.5) return;
    if (s.stats.hasSkis) {
      // swap: the pair you carry goes where the stashed one stood
      if (p.mode === "ski") {
        p.mode = "walk";
        p.vx = p.vy = p.vz = 0;
      }
      const now = takeOff(s, rec.x, rec.z, rec.yaw, rec.rack);
      putOn(s, rec);
      setStash(s, now);
      return toast(s, `You swap pairs: ${stashName(rec)} ${whereTo(s)}, the other pair stays ${rec.rack ? "in the rack" : "planted in the snow"}.`, "info");
    }
    putOn(s, rec);
    setStash(s, null);
    return toast(s, `${rec.rack ? "Out of the rack" : "Pulled out of the snow"}: ${stashName(rec)} ${whereTo(s)}. Q to put them on.`, "good");
  }
  // shop: a rental counter sends someone for your own pair
  if (rec.stolen) return toast(s, `"Those aren't ours." The clerk won't fetch ${rec.stolen.label} for you. Go get them yourself.`, "bad");
  if (s.stats.hasSkis) return toast(s, "You already carry a pair. Get the other one yourself.", "info");
  if (s.stats.money < STASH_FETCH_FEE) return toast(s, `Fetching them is €${STASH_FETCH_FEE}. Your wallet says walk.`, "bad");
  s.stats.money -= STASH_FETCH_FEE;
  putOn(s, rec);
  setStash(s, null);
  toast(
    s,
    `"Left them somewhere? Happens every day." A teenager on a snowmobile brings ${stashName(rec)} back. €${STASH_FETCH_FEE}. Q to put them on.`,
    "good",
  );
}
