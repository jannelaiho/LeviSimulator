/**
 * Hands: a take-away drink you sip (Q), a cigarette you smoke (hold Q with empty hands lights one, Q drags),
 * and things you put down (hold Q) / pick up (E): the drink, your skis (stolen rack skis keep their identity),
 * empties. (Old keys X / Shift+X / Z still send the same commands.)
 * Plain serialisable state on SimState.carry (optional: old saves lack it). No three.js.
 */
import { ITEMS } from "./items";
import { brawlState } from "./brawl";
import { applyCrimeCommand } from "./crime";
import { clamp, day, pick, rand, toast } from "./state";
import { applyBumCommand } from "./bum"; // (bum)
import { wx } from "../weather/state"; // (sweepfix) wind / cold make lighting up harder
import type { StolenSkis } from "./driveTypes";
import type { ItemId, SimState, SimWorld } from "./types";

/** Sips per take-away drink. Anything not listed (shots, stew…) is consumed at the counter as before. */
export const SIPS: Partial<Record<ItemId, number>> = {
  beer: 5,
  lonkero: 4,
  glogi: 4,
  coffee: 4,
  water: 3,
  cider: 5,
  vissy: 4,
  teraglogi: 4,
  minttu: 4,
  gambina: 4,
  kuohari: 6,
  flask: 8,
  ipa: 5,
  stout: 5,
  gt: 4,
  revontuli: 4,
  vodkapatteri: 4,
  wine: 4,
  avec: 4,
  kaakao: 4,
  patteri: 3,
  whitewine: 4, // (venues)
};
export const CIGS_PER_PACK = 10;
export const DRAGS = 7; // (bum) exported
export const BURN_S = 150; // ~2.5 game minutes
const SIP_T = 1.3;
const DRAG_T = 1.6;
/** pick-up reach (m) */
export const REACH = 2.2;

export interface HeldDrink {
  item: ItemId;
  sips: number;
  total: number;
}

export interface GroundItem {
  id: number;
  kind: "skis" | "drink";
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** game minute it was put down */
  t: number;
  day: number;
  item?: ItemId;
  sips?: number;
  total?: number;
  /** skis "borrowed" from a rack (sim/vehicle.ts): keeps the rack slot empty and the label */
  stolen?: StolenSkis | null;
}

export interface CarryState {
  hand: HeldDrink | null;
  smoke: { drags: number; burn: number } | null;
  cigs: number;
  ground: GroundItem[];
  nextId: number;
  /** render hints: seconds left of the sip / drag animation, and counters the renderer watches for sounds */
  sipT: number;
  dragT: number;
  sipSeq: number;
  dragSeq: number;
  lightSeq: number;
  litSeq: number;
  coughSeq: number;
  spillSeq: number;
  /** a drink that just flew out of your hand: lands as ground item `id` */
  fly: { seq: number; id: number; x: number; y: number; z: number } | null;
  spillCd: number;
  emptyT: number;
  /** (bum) who you asked for a cigarette lately, the answer to show (sim/bum.ts); absent until the first ask */
  bum?: import("./bum").BumState;
  /** render hint: what the hands just did (src/hands plays it), see noteHand(); absent until the first */
  act?: HandHints;
}

export type HandHintKind = "eat" | "drink" | "give" | "take";
/** The last few hand actions: seq counts them, ring[seq % HAND_RING] = "kind:item" (an item id, "cig", "eur", …). */
export interface HandHints {
  seq: number;
  ring: string[];
}
export const HAND_RING = 4;

/**
 * Note that the player ate / drank / handed over / was handed `item` just now, for the renderer to animate (the
 * effect has already been applied). Several in one tick are all kept (up to HAND_RING).
 */
export function noteHand(s: SimState, kind: HandHintKind, item: string): void {
  const h = (carryOf(s).act ??= { seq: 0, ring: [] });
  h.seq++;
  h.ring[h.seq % HAND_RING] = `${kind}:${item}`;
}

/** use: sip (or smoke when smoke / no drink) · drop: pick up what is in reach, else put down · put: put down only (never picks up; a cigarette before the skis) */
export type CarryCommand =
  | { a: "use"; smoke?: boolean }
  | { a: "drop"; put?: boolean }
  /** (throw) the drink left your hand (src/player/throwables.ts) … and landed intact at (x, y, z) outdoors */
  | { a: "toss" }
  | { a: "tossLand"; item: ItemId; x: number; y: number; z: number; yaw: number; total: number }
  | import("./bum").BumCommand; // (bum) bum / give a cigarette (sim/bum.ts)

export function carryOf(s: SimState): CarryState {
  if (!s.carry) {
    s.carry = {
      hand: null,
      smoke: null,
      cigs: 0,
      ground: [],
      nextId: 1,
      sipT: 0,
      dragT: 0,
      sipSeq: 0,
      dragSeq: 0,
      lightSeq: 0,
      litSeq: 0,
      coughSeq: 0,
      spillSeq: 0,
      fly: null,
      spillCd: 0,
      emptyT: 0,
    };
  }
  return s.carry;
}

export function drinkName(id: ItemId): string {
  switch (id) {
    case "beer":
      return "beer";
    case "lonkero":
      return "lonkero";
    case "glogi":
      return "glögi";
    case "coffee":
      return "coffee";
    case "water":
      return "water";
    default:
      return ITEMS[id]?.name ?? "drink";
  }
}

/** Nearest ground item you could pick up right now (outdoors, on foot / on skis), or null. */
export function reachable(s: SimState): GroundItem | null {
  const c = s.carry;
  const p = s.player;
  if (!c || !c.ground.length || (p.mode !== "walk" && p.mode !== "ski") || s.interior) return null;
  let best: GroundItem | null = null;
  let bd = REACH;
  for (const g of c.ground) {
    if (g.kind === "skis" ? s.stats.hasSkis : !!c.hand) continue;
    if (c.fly && c.fly.id === g.id) continue;
    const d = Math.hypot(g.x - p.x, g.z - p.z);
    if (d < bd) {
      bd = d;
      best = g;
    }
  }
  return best;
}

export function groundLabel(g: GroundItem): string {
  if (g.kind === "skis") return g.stolen ? `the ${g.stolen.label}` : "your skis";
  if (!g.sips) return "the empty glass";
  return `your ${drinkName(g.item ?? "beer")}`;
}

/** Hooked into buy(): take-away drinks go into your hand, smokes into your pocket. True = handled. */
export function buyToHand(s: SimState, id: ItemId, price = ITEMS[id].price): boolean {
  const c = carryOf(s);
  const st = s.stats;
  const def = ITEMS[id];
  if (id === "smokes") {
    st.money -= price;
    c.cigs += CIGS_PER_PACK;
    noteHand(s, "take", "pack");
    say(s, `${pick(s, def.lines)} (${c.cigs} in the pack. Hold Q with empty hands to light one — outside, please.)`);
    return true;
  }
  const n = SIPS[id];
  if (!n) return false;
  if (s.crime?.weapon) return false; // one hand holds a weapon (sim/crime.ts): down it at the counter
  if (c.hand && c.hand.sips > 0) return false; // hands full: down it at the counter like before
  st.money -= price;
  if ((def.intox ?? 0) > 0) s.record.drinks++;
  const swap = c.hand ? " The bartender takes your empty glass with a sigh." : "";
  c.hand = { item: id, sips: n, total: n };
  c.emptyT = 0;
  noteHand(s, "take", id);
  const how =
    id === "kuohari"
      ? "Q: pop it (stand back) · hold Q: put it down."
      : id === "flask"
        ? "Q: a nip · hold Q: put it down. A Lapland survival tool."
        : "Q: sip · hold Q: put it down. Take-away terrace culture!";
  say(s, `${def.name}, to go.${swap} ${how}`, "good");
  return true;
}

export function applyCarryCommand(s: SimState, cmd: CarryCommand, w: SimWorld): void {
  if (cmd.a === "bum" || cmd.a === "giveCig" || cmd.a === "gotCig") return applyBumCommand(s, cmd); // (bum)
  if (cmd.a === "toss") {
    // (throw) whatever was left in it goes everywhere
    const c = carryOf(s);
    if (!c.hand) return;
    if (c.hand.sips > 0) c.spillSeq++;
    c.hand = null;
    c.emptyT = 0;
    return;
  }
  if (cmd.a === "tossLand") {
    // (throw) an intact glass / can lying in the snow: E picks it up again (empty)
    if (!ITEMS[cmd.item] || s.interior || ![cmd.x, cmd.y, cmd.z, cmd.yaw].every(Number.isFinite)) return;
    addGround(s, {
      kind: "drink",
      x: cmd.x,
      y: cmd.y,
      z: cmd.z,
      yaw: cmd.yaw,
      item: cmd.item,
      sips: 0,
      total: Math.max(1, Math.min(10, Math.round(cmd.total) || 4)),
    });
    return;
  }
  if (cmd.a === "use") {
    const c = carryOf(s);
    if (!cmd.smoke && c.hand) return sip(s);
    return smoke(s, w);
  }
  // an improvised weapon (sim/crime.ts) goes down first (unless this is a pick-up of something in reach)
  if (s.crime?.weapon && (cmd.put || !reachable(s))) return applyCrimeCommand(s, { a: "drop" }, w);
  drop(s, cmd.put);
}

// ------------------------------------------------------------------ drinking

function sip(s: SimState): void {
  const c = carryOf(s);
  const h = c.hand!;
  const p = s.player;
  const st = s.stats;
  if (p.mode === "drive") return toast(s, `Your ${drinkName(h.item)} is in the cup holder. Eyes on the road (and on the poliisi).`, "info");
  if (p.mode === "crashed" || c.sipT > 0) return;
  if (h.sips <= 0) return toast(s, "It's empty. You check twice. Still empty. Q to put the glass down.");
  if (h.item === "kuohari" && h.sips === h.total) {
    // podium finish: the first press sprays half a bottle over everyone
    h.sips -= 2;
    c.sipT = SIP_T;
    c.spillSeq++;
    st.fun += 10 + (p.mode === "inside" ? 6 : 2);
    if (s.party) s.party.cheerSeq++;
    toast(
      s,
      pick(s, [
        "POP! You shake the kuohari and spray it like you just won the World Cup downhill. Everyone within 3 m is now sticky and happy.",
        "POP! The cork hits a lamp. The foam hits a stranger. The stranger cheers. Podium finish!",
      ]),
      "good",
    );
    if (s.party && !s.party.ach.includes("spray")) {
      s.party.ach.push("spray");
      st.fun += 5;
      toast(s, "★ Podium Finish: sprayed kuohari like a champion.", "good");
    }
    return;
  }
  const def = ITEMS[h.item];
  const f = 1 / h.total;
  const before = st.intox;
  st.intox = clamp(st.intox + (def.intox ?? 0) * f, 0, 100);
  st.warmth = clamp(st.warmth + (def.warmth ?? 0) * f, 0, 100);
  st.energy = clamp(st.energy + (def.energy ?? 0) * f * (1 - 0.3 * (st.hangover / 100)), 0, 100);
  st.fun += (def.fun ?? 0) * f;
  h.sips--;
  c.sipT = SIP_T;
  c.sipSeq++;
  noteHand(s, "drink", h.item);
  if (p.mode === "lift" && h.sips === h.total - 1 && rand(s) < 0.5) toast(s, "A drink on the chairlift. The Alps could never.", "drunk");
  if (h.sips === 0) {
    let line = pick(s, def.lines);
    if (before < 50 && st.intox >= 50) line += " You feel AMAZING. Your skiing is probably fine. (It is not.)";
    else if (before < 75 && st.intox >= 75) line += " The world is doing a slow-motion slalom.";
    toast(s, `Last sip. ${line} (Q: put the glass down)`, (def.intox ?? 0) > 0 ? "drunk" : "good");
    c.emptyT = 0;
  } else if (before < 50 && st.intox >= 50) toast(s, "You feel AMAZING. Your skiing is probably fine. (It is not.)", "drunk");
}

function spill(s: SimState, line: string): void {
  const c = carryOf(s);
  if (!c.hand || c.hand.sips <= 0) return;
  c.hand.sips--;
  c.spillSeq++;
  c.spillCd = 6;
  toast(s, line, "drunk");
}

/** The drink leaves your hand at speed and lands somewhere ahead as an empty glass. */
function fling(s: SimState, line: string): void {
  const c = carryOf(s);
  const p = s.player;
  if (!c.hand) return;
  const sp = Math.hypot(p.vx, p.vz);
  const fx = sp > 1 ? p.vx / sp : -Math.sin(p.yaw),
    fz = sp > 1 ? p.vz / sp : -Math.cos(p.yaw);
  const d = 3 + Math.min(8, sp * 0.4) + rand(s) * 2;
  const side = (rand(s) - 0.5) * 3;
  const x = p.x + fx * d - fz * side,
    z = p.z + fz * d + fx * side;
  const g = addGround(s, { kind: "drink", x, y: p.y, z, yaw: rand(s) * 6.28, item: c.hand.item, sips: 0, total: c.hand.total });
  c.fly = { seq: (c.fly?.seq ?? 0) + 1, id: g.id, x: p.x, y: p.y + 1.3, z: p.z };
  c.hand = null;
  c.spillSeq++;
  toast(s, line, "bad");
}

// ------------------------------------------------------------------ smoking

const LIGHT_FAIL = [
  "Click. Click. The wind laughs at you in Finnish.",
  "Click… click… the lighter produces one sad spark.",
  "Click. Your mittens are not designed for this.",
  "Click. You almost set your scarf on fire. Almost.",
];

const LIGHT_FAIL_WIND = ["Click. The wind blows it straight out. Cup your hands and try again.", "Click, flame, gone. This wind has opinions about smoking."];
const LIGHT_FAIL_DRUNK = [
  "Click. You light the filter end. Nope. Turn it round.",
  "Click… click… you are holding the lighter upside down.",
  "You drop the cigarette in the snow, fish it out, blow on it. Try again.",
];

/** (sweepfix) chance a light-up works: ~0.92 calm and sober outdoors; wind, deep cold, drink, a moving lift or skiing fast cost. */
export function lightChance(s: SimState): number {
  const p = s.player;
  if (p.mode === "inside") return 0.95;
  if (p.mode === "ski" && p.speed > 5) return 0.12;
  const sheltered = p.mode === "drive";
  let chance = 0.92 - (s.stats.intox / 100) * 0.4;
  if (!sheltered) {
    chance -= clamp((wx.windMs - 3) * 0.04, 0, 0.35); // gusts
    chance -= clamp((-wx.tempC - 20) * 0.01, 0, 0.15); // −30: stiff fingers, frozen flint
  }
  if (p.mode === "lift") chance -= 0.15;
  return clamp(chance, 0.08, 0.95);
}

function smoke(s: SimState, w: SimWorld): void {
  const c = carryOf(s);
  const p = s.player;
  const st = s.stats;
  if (p.mode === "crashed" || s.blackout) return;
  if (c.smoke) {
    if (c.dragT > 0) return;
    c.smoke.drags--;
    c.dragT = DRAG_T;
    c.dragSeq++;
    st.fun += 0.6;
    const cough = 0.1 + st.hangover * 0.002 + (p.mode === "ski" ? 0.15 : 0) + (p.mode === "lift" ? 0.1 : 0);
    if (rand(s) < cough) {
      c.coughSeq++;
      toast(
        s,
        pick(s, [
          "*cough* *COUGH* The −20 °C air and the smoke disagree inside your lungs.",
          "You cough so hard a reindeer looks up.",
          "*cough* A passing Finn nods sympathetically. Then keeps walking. Very Finnish.",
        ]),
        "bad",
      );
    }
    if (c.smoke.drags <= 0) butt(s);
    return;
  }
  if (c.cigs <= 0)
    return toast(
      s,
      c.hand ? "No smokes left. The shop sells them, at Lapland prices." : "Your hands are empty. Bars sell drinks to go, the shop sells smokes.",
    );
  const inside = p.mode === "inside";
  const chance = lightChance(s); // (sweepfix) calm + sober mostly works; wind, deep cold and drink make it hard
  c.lightSeq++;
  if (rand(s) > chance) {
    // (sweepfix) every miss says so (the lighter fumble on screen is subtle)
    const windy = !inside && p.mode !== "drive" && wx.windMs > 6;
    toast(s, windy ? pick(s, LIGHT_FAIL_WIND) : st.intox > 50 ? pick(s, LIGHT_FAIL_DRUNK) : pick(s, LIGHT_FAIL), "drunk");
    return;
  }
  c.cigs--;
  c.smoke = { drags: DRAGS, burn: BURN_S };
  c.litSeq++;
  c.dragT = 0;
  if (inside) return throwOut(s, w);
  toast(s, `You light up. ${c.cigs} left in the pack. (${p.mode === "drive" ? "The car will smell of this forever." : "Q: take a drag"})`);
}

function butt(s: SimState): void {
  const c = carryOf(s);
  c.smoke = null;
  toast(
    s,
    pick(s, [
      "You flick the butt… into the butt bin. Of course. This is Finland, someone was watching.",
      "Cigarette finished. You bury the butt in the bin by the door like a responsible degenerate.",
      "Done. You aim the butt at the bin, miss, pick it up, and put it in. Lapland is clean and so is your conscience.",
    ]),
  );
}

/** Lit up indoors: the staff walk you out to the smoking area (and the bar holds a grudge for a bit). */
function throwOut(s: SimState, w: SimWorld): void {
  const p = s.player;
  const id = s.interior?.id ?? p.venueId;
  const iw = s.interior ? (w.interior?.(s.interior.id) ?? null) : null;
  const v = id ? w.features.venues.find((q) => q.id === id) : undefined;
  if (iw) p.yaw = iw.door.yaw;
  p.mode = "walk";
  p.venueId = null;
  p.vx = p.vy = p.vz = 0;
  s.interior = null;
  if (v) {
    brawlState(s).bans[v.id] = s.time + 30;
    const who = v.kind === "club" || v.kind === "bar" ? "The bouncer" : v.kind === "hotel" ? "The receptionist" : "The staff";
    toast(
      s,
      `${who} has you by the collar in 0.3 seconds. "Smoking area is OUTSIDE. By the fire basket. Like a normal person." No service here for 30 min.`,
      "bad",
    );
  } else toast(s, 'Teemu opens the door for you: "Porch, my friend. The curtains are new."', "bad");
}

// ------------------------------------------------------------------ drop / pick up

function addGround(s: SimState, g: Omit<GroundItem, "id" | "t" | "day">): GroundItem {
  const c = carryOf(s);
  const it: GroundItem = { ...g, id: c.nextId++, t: s.time, day: day(s) };
  c.ground.push(it);
  if (c.ground.length > 40) c.ground.shift();
  return it;
}

function drop(s: SimState, put = false): void {
  const c = carryOf(s);
  const p = s.player;
  const st = s.stats;
  if (p.mode !== "walk" && p.mode !== "ski" && p.mode !== "inside") return;
  const g = put ? null : reachable(s);
  if (g) return pickUp(s, g);
  const fx = -Math.sin(p.yaw),
    fz = -Math.cos(p.yaw);
  if (c.hand) {
    const h = c.hand;
    c.hand = null;
    if (p.mode === "inside") {
      toast(
        s,
        h.sips ? `You leave your ${drinkName(h.item)} on a table. Someone else's now.` : "You leave the empty glass on a table. The staff sigh in Finnish.",
      );
      return;
    }
    addGround(s, { kind: "drink", x: p.x + fx * 0.8, y: p.y, z: p.z + fz * 0.8, yaw: p.yaw, item: h.item, sips: h.sips, total: h.total });
    toast(
      s,
      h.sips
        ? `You plant your ${drinkName(h.item)} in the snow. It's a fridge out here anyway. (E near it: pick it up)`
        : "You put the empty glass on a snowbank. A tiny monument to your evening.",
    );
    return;
  }
  if (put && c.smoke) return butt(s); // hold Q: the cigarette goes before the skis do
  if (st.hasSkis) {
    // (skiinv) your own skis are inventory: they never go on the ground, you just carry them. Only stolen pairs get dropped.
    if (!s.drive?.skis)
      return toast(
        s,
        p.mode === "ski" ? "Your skis stay with you. Tap Q to take them off." : "Your skis stay with you. Tap Q when you want them back on your feet.",
      );
    if (p.mode === "inside") return toast(s, "Not in here. The cloakroom attendant guards your skis with her life.", "bad");
    if (p.mode === "ski") {
      if (p.speed > 1.5) return toast(s, "Stop first. Dropping your skis at speed is called a yard sale.", "bad");
      p.mode = "walk";
      p.vx = p.vy = p.vz = 0;
    }
    const d = s.drive;
    const stolen = d?.skis ?? null;
    if (d && stolen && d.chaser && d.chaser.itemId === stolen.itemId) {
      // ditching hot skis: the owner gets them back and stops chasing you
      d.taken = d.taken.filter((q) => q !== stolen.itemId);
      d.skis = null;
      d.chaser = null;
      st.hasSkis = false;
      return toast(s, `You ditch the ${stolen.label} in the snow. The owner stops to hug them. You get away. Morally: not really.`, "drunk");
    }
    if (d) d.skis = null;
    st.hasSkis = false;
    addGround(s, { kind: "skis", x: p.x + fx * 1.1, y: p.y, z: p.z + fz * 1.1, yaw: p.yaw + Math.PI / 2, stolen });
    toast(s, `You drop the ${stolen?.label ?? "skis"} in the snow. Unattended skis in Lapland… bold.`);
    return;
  }
  if (c.smoke) return butt(s);
  toast(s, "Nothing to put down. Your hands are as empty as the polar night is long.");
}

function pickUp(s: SimState, g: GroundItem): void {
  const c = carryOf(s);
  c.ground = c.ground.filter((q) => q !== g);
  if (g.kind === "skis") {
    s.stats.hasSkis = true;
    if (g.stolen && s.drive) s.drive.skis = g.stolen;
    toast(s, g.stolen ? `You pick up the ${g.stolen.label} again. Still not yours.` : "Skis back on your shoulder. Q to put them on.", "good");
    return;
  }
  c.hand = { item: g.item ?? "beer", sips: g.sips ?? 0, total: g.total ?? 4 };
  c.emptyT = 0;
  const cold = s.time - g.t > 10 ? " It's slightly frozen now. Slushie mode." : "";
  toast(
    s,
    c.hand.sips
      ? `You pick your ${drinkName(c.hand.item)} back up.${cold} (${c.hand.sips} sip${c.hand.sips === 1 ? "" : "s"} left)`
      : "You pick up an empty glass. Why? Nobody knows.",
  );
}

// ------------------------------------------------------------------ per tick

const SKI_SPILL = [
  "Beer-skiing! Half a sip just left the glass at 50 km/h.",
  "Some of your drink is now airborne and freezing into tiny hail.",
  "Your drink sloshes. A snowboarder gets a free sample.",
];
const WALK_SPILL = [
  "You stumble and some of your drink goes down your sleeve. Warm, then very cold.",
  "Slosh! A lonely sip of your drink lands in the snow. A moment of silence.",
  "You toast an invisible friend. Most of the toast lands on your boots.",
];

export function tickCarry(s: SimState, w: SimWorld, dt: number): void {
  const c = s.carry;
  if (!c) return;
  const p = s.player;
  if (c.sipT > 0) c.sipT = Math.max(0, c.sipT - dt);
  if (c.dragT > 0) c.dragT = Math.max(0, c.dragT - dt);
  if (c.spillCd > 0) c.spillCd -= dt;
  const down = (s.brawl?.downT ?? 0) > 0;

  if (c.hand) {
    if (p.mode === "crashed")
      fling(
        s,
        pick(s, [
          "Your drink does a triple axel and lands somewhere in the snow. 5.9 from the Finnish judge.",
          "The glass flies further than you did. Respect.",
        ]),
      );
    else if (down) fling(s, "Your drink flies out of your hand. Nobody wins a fight like this.");
    else if (c.hand.sips > 0 && c.spillCd <= 0) {
      if (p.mode === "ski" && p.speed > 13 && rand(s) < dt * 0.6) spill(s, pick(s, SKI_SPILL));
      else if (p.mode === "walk" && Math.hypot(p.stumbleX, p.stumbleZ) > 2.2 && rand(s) < dt * 2) spill(s, pick(s, WALK_SPILL));
    }
    if (c.hand && c.hand.sips <= 0 && p.mode === "walk") {
      c.emptyT += dt;
      if (c.emptyT > 25) {
        addGround(s, {
          kind: "drink",
          x: p.x - Math.cos(p.yaw) * 0.7,
          y: p.y,
          z: p.z + Math.sin(p.yaw) * 0.7,
          yaw: p.yaw,
          item: c.hand.item,
          sips: 0,
          total: c.hand.total,
        });
        c.hand = null;
        toast(s, "You put the empty glass on a snowbank. It joins the others.");
      }
    }
  }

  if (c.smoke) {
    c.smoke.burn -= dt;
    if (p.mode === "crashed" || down) {
      c.smoke = null;
      toast(s, "Your cigarette is now somewhere in the snow, hissing. Probably for the best.", "bad");
    } else if (p.mode === "inside") {
      c.smoke = null;
      toast(s, "You stub your cigarette out at the door. Indoor smoking has been illegal in Finland since forever.");
    } else if (c.smoke.burn <= 0) butt(s);
  }

  // ground items age; unattended skis attract "borrowers"
  if (c.ground.length) {
    const today = day(s);
    for (let i = c.ground.length - 1; i >= 0; i--) {
      const g = c.ground[i];
      const age = s.time - g.t;
      const far = Math.hypot(g.x - p.x, g.z - p.z) > 40 || p.mode === "inside";
      let gone = false;
      if (g.kind === "drink") gone = far && age > (g.sips ? 40 : 20);
      else if (!g.stolen && today > g.day) {
        gone = true;
        toast(s, "The rental company collected the skis you left lying around. They were due back anyway.");
      } else if (far && age > 90 && rand(s) < dt * 0.01) {
        gone = true;
        toast(
          s,
          g.stolen
            ? `Somebody "borrowed" the ${g.stolen.label} you left lying around. Circle of life.`
            : "Somewhere in Levi, a stranger is now enjoying your skis. Unattended skis: a Lapland tradition.",
          "bad",
        );
      }
      if (gone) c.ground.splice(i, 1);
    }
  }
  void w;
}

function say(s: SimState, text: string, kind: "info" | "good" | "bad" | "drunk" = "info"): void {
  s.venueLine = text;
  toast(s, text, kind);
}
