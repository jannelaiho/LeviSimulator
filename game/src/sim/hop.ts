/**
 * The big map's teleport to a hotspot (src/maps/hotspots.ts): free, then it needs HOP_COOLDOWN to recharge, so it
 * gets you to the slopes or back to the village but is no way out of a chase. It is refused for the same reasons as
 * the title's hotel start (src/sim/hotelStart.ts) except that stolen skis, worn or carried, do not stop it, and also whenever something is being done to you (knocked
 * down, carried out by a bouncer, mid-fight, falling), in the air or dropping off a lift, sitting or busy, in a race
 * you entered, or while it recharges: a jump would cut those short and skip what they end with. The map asks hopBlock() to show the reason on its card; the sim asks again when the command arrives.
 */
import { hotelStartBlock, HOTEL_BLOCK_TEXT, type HotelBlock } from "./hotelStart";
import { pick, toast, TIME_SCALE } from "./state";
import type { SimState } from "./types";

export const HOP_COOLDOWN = 15 * TIME_SCALE; // game minutes: 15 real seconds

export type HopBlock = HotelBlock | "down" | "putka" | "shotski" | "carried" | "chased" | "fight" | "air" | "seated" | "race" | "cooldown";

export const HOP_BLOCK_TEXT: Record<HopBlock, string> = {
  ...HOTEL_BLOCK_TEXT,
  down: "not while you are down",
  putka: "not from the putka",
  shotski: "finish the shot ski first",
  carried: "not while the bouncer has hold of you",
  chased: "not while the skis' owner is after you",
  fight: "not in the middle of a fight",
  air: "land first",
  seated: "stand up first",
  race: "not in the middle of a race",
  cooldown: "recharging",
};

interface RaceFields {
  run?: unknown;
  sled?: { done: boolean } | null;
  air?: { phase: string } | null;
}

function racing(s: SimState): boolean {
  const h = (s as SimState & { happenings?: RaceFields }).happenings;
  if (h && (h.run || (h.sled && !h.sled.done) || (h.air && h.air.phase !== "result"))) return true;
  return !!s.xc?.race;
}

export function hopWait(s: SimState): number {
  const at = s.cooldown.hop;
  if (at === undefined) return 0;
  const d = s.time - at;
  return d < 0 || d >= HOP_COOLDOWN ? 0 : HOP_COOLDOWN - d;
}

export function hopBlock(s: SimState): HopBlock | null {
  const p = s.player;
  const b = hotelStartBlock(s, true);
  if (b === "busy") {
    if (p.mode === "crashed") return "down";
    if (s.brawl?.putka) return "putka";
    return s.shotski?.run ? "shotski" : "busy";
  }
  if (b) return b;
  if (s.drive?.chaser) return "chased";
  if (s.blackout || p.pee) return "busy";
  const br = s.brawl;
  if (br?.eject) return "carried";
  if ((br?.downT ?? 0) > 0 || p.fall) return "down";
  if (br?.swing || br?.dodge) return "fight";
  if (p.liftDrop || (p.mode !== "inside" && !p.grounded)) return "air";
  if (p.bench) return "seated";
  if (racing(s)) return "race";
  if (hopWait(s) > 0) return "cooldown";
  return null;
}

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
      "Teleported. It takes a few seconds to recharge, like you.",
    ]),
    "info",
  );
  return true;
}
