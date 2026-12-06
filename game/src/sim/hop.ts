/**
 * The big map's teleport to a hotspot (src/maps/hotspots.ts): free, then it needs HOP_COOLDOWN to recharge, so it
 * gets you to the slopes or back to the village but is no way out of a chase. It is refused for the same reasons as
 * the title's hotel start (src/sim/hotelStart.ts), and also whenever something is being done to you (knocked
 * down, carried out by a bouncer, mid-fight, falling), in the air or dropping off a lift, sitting or busy, in a race
 * you entered, or while it recharges: a jump would cut those short and skip what they end with. The map asks hopBlock() to show the reason on its card; the sim asks again when the command arrives.
 */
import { hotelStartBlock, HOTEL_BLOCK_TEXT, type HotelBlock } from "./hotelStart";
import { pick, toast } from "./state";
import type { SimState } from "./types";

/** game minutes between teleports: two real minutes at TIME_SCALE 1 */
export const HOP_COOLDOWN = 120;

export type HopBlock = HotelBlock | "down" | "putka" | "shotski" | "carried" | "fight" | "air" | "seated" | "race" | "cooldown";

/** the reason on the map's card and in the toast, after "Teleport: " */
export const HOP_BLOCK_TEXT: Record<HopBlock, string> = {
  ...HOTEL_BLOCK_TEXT,
  down: "not while you are down",
  putka: "not from the putka",
  shotski: "finish the shot ski first",
  carried: "not while the bouncer has hold of you",
  fight: "not in the middle of a fight",
  air: "land first",
  seated: "stand up first",
  race: "not in the middle of a race",
  cooldown: "recharging",
};

/** the fields of the race state (src/events/rules.ts HappState) that say you are in one */
interface RaceFields {
  run?: unknown;
  sled?: { done: boolean } | null;
  air?: { phase: string } | null;
}

/** in a slalom run, a sled derby heat or a big-air session, or on a cross-country time trial */
function racing(s: SimState): boolean {
  const h = (s as SimState & { happenings?: RaceFields }).happenings;
  if (h && (h.run || (h.sled && !h.sled.done) || (h.air && h.air.phase !== "result"))) return true;
  return !!s.xc?.race;
}

/** Game minutes until the next teleport (0 = ready). A clock that went back (a new world clock) does not lock it. */
export function hopWait(s: SimState): number {
  const at = s.cooldown.hop;
  if (at === undefined) return 0;
  const d = s.time - at;
  return d < 0 || d >= HOP_COOLDOWN ? 0 : HOP_COOLDOWN - d;
}

/** null = the teleport may go now. Reads the state and changes nothing. */
export function hopBlock(s: SimState): HopBlock | null {
  const p = s.player;
  const b = hotelStartBlock(s);
  if (b === "busy") {
    if (p.mode === "crashed") return "down";
    if (s.brawl?.putka) return "putka";
    return s.shotski?.run ? "shotski" : "busy";
  }
  if (b) return b;
  if (s.blackout || p.pee) return "busy";
  const br = s.brawl;
  // the bouncer's carry ends in the ban, the confiscation and the snow; a knockdown ends in getting up
  if (br?.eject) return "carried";
  if ((br?.downT ?? 0) > 0 || p.fall) return "down";
  if (br?.swing || br?.dodge) return "fight";
  // a trick lives only in the air: a leftover one on the ground (teleported mid-jump) is no reason to refuse
  if (p.liftDrop || (p.mode !== "inside" && !p.grounded)) return "air";
  if (p.bench) return "seated";
  if (racing(s)) return "race";
  if (hopWait(s) > 0) return "cooldown";
  return null;
}

/** The command arrived: true = go (the cooldown starts now); false = refused, with the reason as a toast. */
export function hopStart(s: SimState): boolean {
  const b = hopBlock(s);
  if (b) {
    toast(s, `Teleport: ${HOP_BLOCK_TEXT[b]}.`, "info");
    return false;
  }
  s.cooldown.hop = s.time;
  toast(
    s,
    pick(s, [
      "Teleported. Your ears pop. The taxi drivers will never know.",
      "Teleported. A reindeer saw it happen and has decided not to talk about it.",
      "Teleported. It takes a couple of minutes to recharge, like you.",
    ]),
    "info",
  );
  return true;
}
