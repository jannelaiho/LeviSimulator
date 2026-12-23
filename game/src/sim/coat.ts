import { CLUB_CLOSE_H } from "./clubs";
import { clamp, pick, rand, toast } from "./state";
import { tempC } from "./pee";
import { fmtTemp } from "../weather/events";
import { wx } from "../weather/state";
import type { SimState, SimWorld } from "./types";
import type { CoatCommand, CoatState } from "./coatTypes";
export type { CoatCommand, CoatState } from "./coatTypes";

export const COAT_FEE = 3;

export function coatOf(s: SimState): CoatState {
  return (s.coat ??= { at: null, name: "", ticket: 0, day: 0, chill: 0, sweat: 0, warned: false, was: null, stage: 0, cd: 0 });
}

export const jacketOff = (s: SimState): boolean => !!s.coat?.at;

const nightOf = (s: SimState): number => Math.floor((s.time - CLUB_CLOSE_H * 60) / 1440) + 1;

function clearTicket(c: CoatState): void {
  c.at = null;
  c.name = "";
  c.ticket = 0;
  c.chill = Math.min(c.chill, 30);
  c.warned = false;
}

export function giveJacketBack(s: SimState, venueId: string): boolean {
  const c = s.coat;
  if (c?.at !== venueId) return false;
  clearTicket(c);
  return true;
}

const kindOf = (s: SimState, w: SimWorld, id: string | null | undefined) => (id ? w.features.venues.find((v) => v.id === id)?.kind : undefined);

export function applyCoatCommand(s: SimState, cmd: CoatCommand, w: SimWorld): void {
  const it = s.interior;
  if (!it || s.player.mode !== "inside") return;
  const c = coatOf(s);
  const st = s.stats;
  const iw = w.interior?.(it.id);
  const name = iw?.name ?? "the club";
  if (cmd === "check") {
    if (c.at === it.id) return void toast(s, `Your jacket is already here. Ticket #${c.ticket}.`);
    if (c.at) return void toast(s, `Your jacket is still at the narikka (cloakroom) of ${c.name}.`, "bad");
    if (st.money < COAT_FEE) return void toast(s, `Narikka: €${COAT_FEE}. You have €${Math.floor(st.money)}.`, "bad");
    st.money -= COAT_FEE;
    c.ticket = rand(s) < 0.04 ? 666 : 10 + Math.floor(rand(s) * 290);
    c.at = it.id;
    c.name = name;
    c.day = nightOf(s);
    c.warned = false;
    c.sweat = 0;
    toast(
      s,
      pick(s, [
        `Narikka #${c.ticket}. €${COAT_FEE}. You are now 100% more dance-ready.`,
        `€${COAT_FEE}, ticket #${c.ticket}. Your mittens go into the sleeve.`,
        `Ticket #${c.ticket}. Your jacket joins forty identical black ones.`,
      ]),
      "good",
    );
    return;
  }
  if (!c.at) return void toast(s, "You're already wearing your jacket.");
  if (c.at !== it.id) return void toast(s, `Wrong narikka. Your jacket (#${c.ticket}) is at ${c.name}.`, "bad");
  const overnight = nightOf(s) > c.day;
  toast(
    s,
    overnight
      ? `Ticket #${c.ticket}: "Ah, the one that spent the night." Your jacket looks rested. You don't.`
      : pick(s, [`Ticket #${c.ticket}. Jacket on, hat on: ${fmtTemp(wx.hereC)}, bring it.`, `#${c.ticket}: your jacket, warm from the radiator.`]),
    "good",
  );
  clearTicket(c);
}

export function coatStopsLeave(s: SimState, w: SimWorld): boolean {
  const c = s.coat;
  const it = s.interior;
  if (!c?.at || !it || c.at !== it.id || c.warned || s.brawl?.eject) return false;
  c.warned = true;
  toast(s, `Your jacket is still in the narikka (#${c.ticket}). It's ${fmtTemp(wx.hereC)} outside. E again to go anyway.`, "bad");
  void w;
  return true;
}

export function coatAfterAct(s: SimState, action: string, w: SimWorld): void {
  if (action !== "dance" && action !== "mosh" && action !== "surf") return;
  const c = coatOf(s);
  const kind = kindOf(s, w, s.interior?.id ?? s.player.venueId);
  if (c.at) {
    s.stats.fun += 2;
    if (c.cd <= 0) {
      c.cd = 40;
      toast(
        s,
        pick(s, [
          "Jacket in the narikka, arms free: your dancing is 30% better.",
          "No jacket: you attempt a spin. It works!",
          "Hoodie mode: you dance without overheating.",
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
        "Dancing in a down jacket. You are now a sauna.",
        "Your jacket is made for the cold. The dance floor isn't. (Narikka: €3, by the door.)",
        "Sweat runs down your back. Someone hands you a napkin.",
      ]),
      "bad",
    );
  }
}

const CHILL_LINES = [
  "Your jacket is in the narikka, warm and smug.",
  "Your ears are frozen. (Jacket: still in the narikka.)",
  "A reindeer looks at your hoodie with pity.",
  "Your nose hairs have frozen into tiny icicles.",
  'A local says "No jacket? Brave." It is not a compliment.',
];

export function tickCoat(s: SimState, w: SimWorld, dt: number): void {
  const c = s.coat;
  if (!c) return;
  if (c.cd > 0) c.cd -= dt;
  const p = s.player;
  const inId = p.mode === "inside" ? (s.interior?.id ?? p.venueId ?? "?") : null;
  if (c.at && w.interior && !w.interior(c.at) && !w.features.venues.some((v) => v.id === c.at)) {
    toast(s, `The narikka of ${c.name || "a place that no longer exists"} mailed your jacket back.`, "good");
    c.at = null;
    c.ticket = 0;
  }
  if (c.at && c.was === c.at && inId !== c.at) {
    c.stage = 0;
    c.warned = false;
    if (!inId) toast(s, CHILL_LINES[0], "bad");
  }
  if (inId === c.at && c.was !== c.at) c.warned = false;
  c.was = inId;
  if (c.at && !inId) {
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
          `Your jacket is at ${c.name}, ticket #${c.ticket}.`,
          "Your teeth chatter in Morse code: J-A-C-K-E-T.",
          "Frost forms on your eyebrows. It's a look.",
        ]),
        "bad",
      );
    }
  } else {
    c.chill = clamp(c.chill - (inId ? 4 : 2) * dt, 0, 100);
    if (c.chill < 20) c.stage = 0;
  }
  const kind = kindOf(s, w, inId);
  if (!c.at && inId && kind === "club") c.sweat = clamp(c.sweat + 0.004 * dt, 0, 1);
  else c.sweat = clamp(c.sweat - 0.02 * dt, 0, 1);
  if (!c.at && c.sweat >= 0.6 && c.cd <= 0 && inId) {
    c.cd = 60;
    toast(
      s,
      pick(s, ["You're steaming in your jacket. The narikka is by the door, €3.", "Your jacket has its own climate now. Hand it in at the narikka?"]),
      "bad",
    );
  }
}
