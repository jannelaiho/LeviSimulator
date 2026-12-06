/**
 * (coat) Narikka: the coat check. Hand in your jacket (and the hat in its sleeve) for €3 and a numbered ticket,
 * collect it at the same counter. The jacket stays at that venue until you come back for it (held overnight
 * too). Plain serialisable state on SimState.coat (saved with the character; old saves lack it).
 *
 * - Leaving without it: one warning at the door (you get bounced back in), then out you go in a hoodie:
 *   CoatState.chill rises fast outdoors (stats.warmth is pinned at 100 by sim/index.ts, so the cold lives here),
 *   with escalating lines. Any warm interior, or the jacket back on, thaws you.
 * - Dancing without it: a small fun bonus. Dancing in a club with it on: you sweat (CoatState.sweat + lines).
 * Rendering (the under-layer look, the jacket on the rack, the ticket line): src/player/coatCheck.ts.
 */
import { clamp, day, pick, rand, toast } from "./state";
import { tempC } from "./pee";
import type { SimState, SimWorld } from "./types";

export const COAT_FEE = 3;

export interface CoatState {
  /** interior id where the jacket hangs (null = you're wearing it) */
  at: string | null;
  /** venue name for the ticket line */
  name: string;
  ticket: number;
  /** game day it was checked (held overnight: collected on a later day) */
  day: number;
  /** 0..100 cold without the jacket outdoors */
  chill: number;
  /** 0..1 sweaty from dancing / standing in a club in a down jacket */
  sweat: number;
  /** door warning given on this visit */
  warned: boolean;
  /** interior id we were in last tick (detects walking out) */
  was: string | null;
  /** chill line stage reached (0..4) */
  stage: number;
  /** flavour cooldown (game min) */
  cd: number;
}

export type CoatCommand = "check" | "collect";

export function coatOf(s: SimState): CoatState {
  return (s.coat ??= { at: null, name: "", ticket: 0, day: 0, chill: 0, sweat: 0, warned: false, was: null, stage: 0, cd: 0 });
}

/** Is the jacket off (in a coat check somewhere)? */
export const jacketOff = (s: SimState): boolean => !!s.coat?.at;

const kindOf = (s: SimState, w: SimWorld, id: string | null | undefined) => (id ? w.features.venues.find((v) => v.id === id)?.kind : undefined);

export function applyCoatCommand(s: SimState, cmd: CoatCommand, w: SimWorld): void {
  const it = s.interior;
  if (!it || s.player.mode !== "inside") return;
  const c = coatOf(s);
  const st = s.stats;
  const iw = w.interior?.(it.id);
  const name = iw?.name ?? "the club";
  if (cmd === "check") {
    if (c.at === it.id) return void toast(s, `Your jacket is already here. Ticket #${c.ticket}. The attendant points at it, slowly.`);
    if (c.at) return void toast(s, `Your jacket is still at the narikka of ${c.name}. You're wearing a hoodie. There is nothing left to check.`, "bad");
    if (st.money < COAT_FEE)
      return void toast(s, `Narikka: €${COAT_FEE}. You have €${Math.floor(st.money)}. The attendant hands your jacket back without a word.`, "bad");
    st.money -= COAT_FEE;
    // a ticket number; now and then the legendary 666
    c.ticket = rand(s) < 0.04 ? 666 : 10 + Math.floor(rand(s) * 290);
    c.at = it.id;
    c.name = name;
    c.day = day(s);
    c.warned = false;
    c.sweat = 0;
    toast(
      s,
      pick(s, [
        `Narikka #${c.ticket}. €${COAT_FEE}. Jacket on a hanger, hat in the sleeve. You are now 40 % lighter and 100 % more dance-ready.`,
        `€${COAT_FEE}, ticket #${c.ticket}. The attendant folds your mittens into the sleeve like a Finnish grandmother.`,
        `Ticket #${c.ticket}. Your jacket joins forty identical black ones. Yours is the ${c.ticket === 666 ? "cursed" : "colourful"} one.`,
      ]),
      "good",
    );
    return;
  }
  // collect
  if (!c.at) return void toast(s, "You're already wearing your jacket. The attendant offers to take it. €3.");
  if (c.at !== it.id) return void toast(s, `Wrong narikka. Your jacket (#${c.ticket}) is at ${c.name}.`, "bad");
  const overnight = day(s) > c.day;
  toast(
    s,
    overnight
      ? `Ticket #${c.ticket}: "Ah, the one that spent the night." Your jacket was held after closing. It looks rested. You don't.`
      : pick(s, [
          `Ticket #${c.ticket}. The attendant finds it in four seconds. Jacket on, hat on: −24 °C, bring it.`,
          `#${c.ticket}: your jacket, warm from the radiator. Best feeling in Lapland.`,
        ]),
    "good",
  );
  c.at = null;
  c.name = "";
  c.ticket = 0;
  c.chill = Math.min(c.chill, 30);
  c.warned = false;
}

/**
 * Called from the "leave" command (sim/commands.ts): the first time you head for the door without your jacket,
 * you're warned and stay inside (put back by the door). Returns true if the exit was stopped.
 */
export function coatStopsLeave(s: SimState, w: SimWorld): boolean {
  const c = s.coat;
  const it = s.interior;
  if (!c?.at || !it || c.at !== it.id || c.warned || s.brawl?.eject) return false;
  c.warned = true;
  // (sweepfix) you stay at the door (no longer put back at the spawn, out of the exit's reach): a second E leaves
  toast(s, `Your jacket is still in the narikka (#${c.ticket}). It's ${tempC(s)} °C outside. E again to go anyway.`, "bad");
  void w;
  return true;
}

/** After a dance / mosh (sim/commands.ts act): the jacket bonus or the sweat. */
export function coatAfterAct(s: SimState, action: string, w: SimWorld): void {
  if (action !== "dance" && action !== "mosh" && action !== "surf") return;
  const c = coatOf(s);
  const kind = kindOf(s, w, s.interior?.id ?? s.player.venueId);
  if (c.at) {
    s.stats.fun += 2; // light as a reindeer without a sled
    if (c.cd <= 0) {
      c.cd = 40;
      toast(
        s,
        pick(s, [
          "Jacket in the narikka, arms free: your dancing is 30 % better. (Source: you.)",
          "No down jacket = full range of motion. You attempt a spin. It works!",
          "Hoodie mode: you dance without overheating. The Finns nod in silent respect.",
        ]),
        "good",
      );
    }
    return;
  }
  if (kind !== "club" && kind !== "bar") return;
  c.sweat = clamp(c.sweat + 0.3, 0, 1);
  if (c.cd <= 0) {
    c.cd = 40;
    toast(
      s,
      pick(s, [
        "Dancing in a down jacket. You are now a sauna. A walking, sweating sauna.",
        "Your jacket is rated to −30 °C. The dance floor is +28 °C. Do the maths. (Narikka: €3, by the door.)",
        "Sweat runs down your back in a down parka. Someone hands you a napkin. Then another.",
      ]),
      "bad",
    );
  }
}

const CHILL_LINES = [
  "You step out in your hoodie. The air bites. Your jacket is in the narikka, warm and smug.",
  "Your ears have gone quiet. Not peaceful. Frozen. (Jacket: still in the narikka.)",
  "A reindeer looks at your hoodie with pity. Reindeer don't do pity.",
  "Your nose hairs have frozen into tiny icicles. Each breath is a wind chime.",
  'You can no longer feel your elbows. A passing local says "No jacket? Brave." It is not a compliment.',
];

/** Every tick: the cold outside without the jacket, thawing inside, sweat, a save whose venue vanished. */
export function tickCoat(s: SimState, w: SimWorld, dt: number): void {
  const c = s.coat;
  if (!c) return;
  if (c.cd > 0) c.cd -= dt;
  const p = s.player;
  const inId = p.mode === "inside" ? (s.interior?.id ?? p.venueId ?? "?") : null;
  // a save loaded with the jacket at a place that no longer exists: give it back
  if (c.at && w.interior && !w.interior(c.at) && !w.features.venues.some((v) => v.id === c.at)) {
    toast(s, `The narikka of ${c.name || "a place that no longer exists"} mailed your jacket back (#${c.ticket}). It's on you again.`, "good");
    c.at = null;
    c.ticket = 0;
  }
  // walked out of the venue with the jacket still in there
  if (c.at && c.was === c.at && inId !== c.at) {
    c.stage = 0;
    c.warned = false; // next visit warns again
    if (!inId) toast(s, CHILL_LINES[0], "bad");
  }
  if (inId === c.at && c.was !== c.at) c.warned = false; // back in the venue
  c.was = inId;
  if (c.at && !inId) {
    // hoodie outdoors: ~70 s from fine to frozen (night is worse, lifts are windier)
    const rate = 1.4 + (tempC(s) < -20 ? 0.3 : 0) + (p.mode === "lift" ? 0.6 : 0) + (p.mode === "ski" ? p.speed * 0.02 : 0);
    c.chill = clamp(c.chill + rate * dt, 0, 100);
    const stage = c.chill >= 95 ? 4 : c.chill >= 70 ? 3 : c.chill >= 45 ? 2 : c.chill >= 20 ? 1 : 0;
    if (stage > c.stage) {
      c.stage = stage;
      if (stage > 0) toast(s, CHILL_LINES[stage], "bad");
    }
    if (c.chill >= 100 && c.cd <= 0 && rand(s) < dt * 0.05) {
      c.cd = 25;
      toast(
        s,
        pick(s, [
          `You are a popsicle in a hoodie. ${c.name} (and ticket #${c.ticket}) is that way.`,
          "Your teeth chatter in Morse code: J-A-C-K-E-T.",
          "Frost forms on your eyebrows. It's a look. Not a good one.",
        ]),
        "bad",
      );
    }
  } else {
    c.chill = clamp(c.chill - (inId ? 4 : 2) * dt, 0, 100);
    if (c.chill < 20) c.stage = 0;
  }
  // sweat: a down jacket in a club slowly cooks you; it dries off without
  const kind = kindOf(s, w, inId);
  if (!c.at && inId && kind === "club") c.sweat = clamp(c.sweat + 0.004 * dt, 0, 1);
  else c.sweat = clamp(c.sweat - 0.02 * dt, 0, 1);
  if (!c.at && c.sweat >= 0.6 && c.cd <= 0 && inId) {
    c.cd = 60;
    toast(
      s,
      pick(s, [
        "You're steaming like a kiuas in your jacket. The narikka is right by the door, €3.",
        "Your jacket has its own climate now. Tropical. Hand it in at the narikka?",
      ]),
      "bad",
    );
  }
}
