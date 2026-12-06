/**
 * The big map's teleport to a hotspot (src/maps/hotspots.ts): free, then it needs HOP_COOLDOWN to recharge, so it
 * gets you to the slopes or back to the village but is no way out of a chase. It is refused for the same reasons as
 * the title's hotel start (src/sim/hotelStart.ts), and also mid-blackout, in a race you entered, or while it
 * recharges. The map asks hopBlock() to show the reason on its card; the sim asks again when the command arrives.
 */
import { hotelStartBlock, HOTEL_BLOCK_TEXT, type HotelBlock } from "./hotelStart";
import { pick, toast } from "./state";
import type { SimState } from "./types";

/** game minutes between teleports: two real minutes at TIME_SCALE 1 */
export const HOP_COOLDOWN = 120;

export type HopBlock = HotelBlock | "down" | "putka" | "shotski" | "race" | "cooldown";

/** the reason on the map's card and in the toast, after "Teleport: " */
export const HOP_BLOCK_TEXT: Record<HopBlock, string> = {
  ...HOTEL_BLOCK_TEXT,
  down: "not while you are down",
  putka: "not from the putka",
  shotski: "finish the shot ski first",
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
  const b = hotelStartBlock(s);
  if (b === "busy") {
    if (s.player.mode === "crashed") return "down";
    if (s.brawl?.putka) return "putka";
    return s.shotski?.run ? "shotski" : "busy";
  }
  if (b) return b;
  if (s.blackout) return "busy";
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
