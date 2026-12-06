/**
 * Taking skis from people (NPCs only, behind SKIROB_ENABLED in src/flags.ts).
 *
 * Who has skis: pedestrians carrying them on the shoulder (Ped.carry), people standing outside a bar / in a door queue
 * with skis (Stander.skis), the lift queue (QueueMember act 0), and slope skiers / boarders (stopped, fallen or knocked
 * down; moving skiers are not in npcs.bodies). The NPC structs are private to their modules, so they are told apart by
 * their own fields (see ownerOf); nothing in src/npc changes except the one draw line in rig.ts (skiless looks).
 *
 * Three ways, all on E through the existing action registry (no new keys, no permanent prompt):
 *   - knocked down (fight "down") or wiped out in the snow: E "Take the skier's skis" (priority just above crime:rob,
 *     same at() spot; their wallet is the next E). Kids allowed (crime.ts robs knocked-down kids too) at heat 26.
 *   - snatch and run: Hold E on the pickpocket prompt (crime:pickpocket's own target) when that person carries skis.
 *     Kids / patrol / poliisi / bouncers are never pickpocket targets, so never snatch targets.
 *   - threat: Hold E on the Talk prompt with a weapon in hand, or at someone you knocked down in the last 90 s.
 * The hold variants exist only while such a target is in front of you (getters on the decorated actions), so the
 * pickpocket tap and the social Hold E menu behave exactly as before everywhere else.
 *
 * Result: without skis of your own, the same stolen pair a rack gives (DriveState.skis + stats.hasSkis; Q puts them on).
 * With your own pair (rental / bought), the stolen one is carried beside it (SimState.skirob.carried, one at a time, the
 * prompts hide while you carry one): crime:fence sells it first, Hold Q (the skis action's quiet put-down) or its slot
 * on the equipment wheel (the touch route) ditches it in the snow, E (skirob:pickup) carries it again. "Take" also works stopped on skis; snatch / threat only on foot. Consequences: poliisi heat through
 * the crime "heat" command (+2 per witness, max +6), bystanders panic (npcs.panic), the victim shouts and fights back or
 * flees (npcs.provoke / brawl.scare, fight2 entry points); if they knock you down while you hold their skis they take
 * them back. The victim is drawn without skis from then on; robbed slope skiers walk off on foot (their run-out walk).
 * NPC crowds are per client: all of this is local, like pickpocketing.
 */
import type { NpcSystem } from "../npc";
import type { Body, Ctx } from "../npc/common";
import type { Look } from "../npc/rig";
import { ROLE_LABEL } from "../npc/talk";
import type { Command, SimState, Toast } from "../sim";
import { toast } from "../sim/state";
import { driveOf, skiLabel } from "../sim/vehicle";
import { carryOf, REACH } from "../sim/carry";
import { day } from "../sim/state";
import type { StolenSkis } from "../sim/driveTypes";
import { isGun, WEAPONS, type WeaponId } from "../combat/weapons";
import { actionById, PRIORITY, registerAction, type ContextAction } from "../player/actions";
import { audio } from "../audio";
import { skiless } from "./skiless";
import { addHoldVariant } from "./holdVariant";
import { SKIROB_ENABLED } from "../flags";
import { TOUCH } from "../ui/device";
import type { EquipSlot, Wheels } from "../player/wheels";

export interface SkiRobDeps {
  npcs: NpcSystem;
  getState: () => SimState;
  /** the equipment wheel / touch HANDS fan: ditching the carried pair has a slot there (touch has no Hold Q) */
  wheels: Wheels;
  /** a HUD line with key caps (hud.toast) */
  notice: (t: Toast) => void;
}

type Owner = "ped" | "stander" | "queue" | "skier";
/** the fields that tell the NPC structs apart (Ped, Stander in pedestrians.ts; Skier, QueueMember in skiers.ts) */
interface Loose {
  look?: Look;
  carry?: boolean;
  sled?: boolean;
  conga?: boolean;
  guide?: boolean;
  soc?: unknown;
  skis?: boolean;
  sk?: string;
  act?: number;
  board?: boolean;
  run?: number;
  fallT?: number;
  out?: number;
  patrol?: boolean;
  akja?: boolean;
  active?: boolean;
  leader?: unknown;
  restT?: number;
  dest?: number;
  legs?: number;
  outT?: number;
  wallT?: number;
  gx?: number;
  gz?: number;
  wx?: number;
  wz?: number;
}
type B = Body & Loose;

const SKIS: StolenSkis[] = [
  { itemId: 0, label: "Rossignolo Hero twin-tips", kind: "normal" },
  { itemId: 0, label: "Salamonni freeride skis", kind: "normal" },
  { itemId: 0, label: "Heady Supershape-ish carvers", kind: "normal" },
  { itemId: 0, label: "Fishcher RC-Fast race skis", kind: "race" },
  { itemId: 0, label: "Atomik Redsterr GS race skis", kind: "race" },
];
const KID_SKIS: StolenSkis = { itemId: 0, label: "Little Lumi kid's skis, 90 cm", kind: "kids" };
const BYSTANDER = ["Varas!", "He's taking their skis!", "Poliisi! POLIISI!", "Not cool, tourist!", "Ski thief!"];
const SNATCHED = ["MY SKIS! VARAS!", "HEI! Ne on mun sukset!", "Come back with those!!", "Perkele! My skis!"];
const HOLD_ON = ["Hands OFF!", "Nice try, varas!", "These are MINE!", "Hei! Hei! HEI!"];
const HAND_OVER = ["O-okay! Take them!", "Just… take them. They pinch anyway.", "Fine! They were rentals!", "Please don't hit me with that."];
const REFUSE = ["You and whose army?", "With THAT? No.", "Ha! Go rent your own.", "Nope. Come here!"];
const DOWN_SAD = ["…my skis…", "Not the skis…", "Ow. And now no skis.", "*sad groan*"];
const SILLY: WeaponId[] = ["chicken", "baguette", "fish", "snowball"];
/** a threat without a weapon works on someone you knocked down this recently (s, render clock) */
const BEATEN_S = 90;
/** a victim can take their skis back for this long (s) */
const GRUDGE_S = 60;
/**
 * A snatch or threat started on someone still goes through if they step away during the hold (m from the player):
 * a walker covers about half a metre in the HOLD_S it takes, which carries them out of the 1.8 m pickpocket reach.
 */
const LUNGE_M = 2.6;

let seq = 0;
const rnd = (): number => api.force ?? Math.random();
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** debug / tests (window.__leviSkirob) */
export const api = {
  /** fixed roll 0..1 for the snatch / threat chance (null = random) */
  force: null as number | null,
  stats: { took: 0, snatched: 0, snatchFailed: 0, threatened: 0, threatFailed: 0, takenBack: 0 },
  /** the last attempt; d = metres between you and them when it happened */
  last: null as null | { how: string; ok: boolean; chance?: number; heat: number; label: string; d: number },
  /** the last person whose skis were taken */
  victim: null as Body | null,
};

function ownerOf(b: Body): Owner | null {
  const q = b as B;
  if (typeof q.run === "number" && typeof q.fallT === "number") return q.active !== false && !q.patrol && !q.akja ? "skier" : null;
  if (typeof q.act === "number" && typeof q.board === "boolean") return q.act === 0 ? "queue" : null;
  if (typeof q.sk === "string" && typeof q.skis === "boolean") return q.skis ? "stander" : null;
  if (typeof q.carry === "boolean" && typeof q.sled === "boolean") return q.carry && !q.conga && !q.guide && !q.soc ? "ped" : null;
  return null;
}

/** a person (no officers, patrol, bouncers, instructors) who still has skis / a board */
function hasSkis(b: Body): boolean {
  const q = b as B;
  if (!b.role || b.react || !q.look || skiless.has(q.look)) return false;
  if (b.role === "police" || b.role === "patrol" || b.role === "instructor" || b.role === "driver" || b.role === "reindeer") return false;
  if (b.kind === "bouncer" || b.kind === "patrol" || b.kind === "deer" || b.kind === "bear" || b.kind === "moose") return false;
  return ownerOf(b) !== null;
}

const isBoard = (b: Body): boolean => !!(b as B).board;
const gear = (b: Body): string => (isBoard(b) ? "board" : "skis");
const nameOf = (b: Body): string => (b.role ? ROLE_LABEL[b.role] : "skier");

/** (skirob) the extra stolen pair carried next to your own skis (optional SimState field: old saves lack it) */
type WithCarried = SimState & { skirob?: { carried: StolenSkis | null } };
export const carriedOf = (s: SimState): StolenSkis | null => (s as WithCarried).skirob?.carried ?? null;
const setCarried = (s: SimState, m: StolenSkis | null): void => void (((s as WithCarried).skirob ??= { carried: null }).carried = m);
/** stopped on skis (a fallen skier's pair can be taken without stepping out of your bindings) */
const stoppedOnSkis = (s: SimState): boolean => s.player.mode === "ski" && !s.player.butt && s.player.speed < 0.5;

/**
 * Not knocked down, outdoors, and on foot (or stopped on skis when `onSkis`). Without a pair of your own the stolen
 * one becomes yours (as from a rack); with one, it is carried beside it: one carried pair at a time.
 */
function canTake(s: SimState, onSkis = false): boolean {
  if (s.interior || (s.brawl?.downT ?? 0) > 0) return false;
  if (s.player.mode !== "walk" && !(onSkis && stoppedOnSkis(s))) return false;
  return s.stats.hasSkis ? !carriedOf(s) : s.player.mode === "walk";
}

export function initSkiRob(d: SkiRobDeps): void {
  if (!SKIROB_ENABLED) return;
  const { npcs, getState, wheels, notice } = d;
  const beaten = new WeakMap<Body, number>();
  const grudges: { b: Body; id: number; t: number }[] = [];
  let now = 0;
  let decorated = false;

  const heat = (c: Command[], amount: number, reason: string) => c.push({ type: "crime", cmd: { a: "heat", amount, reason } });
  const say = (b: Body, text: string) => npcs.say(text, b.x, b.y + b.h + 0.3, b.z);
  const witnesses = (b: Body): number => Math.min(6, npcs.panic(b.x, b.z, 14, BYSTANDER, b) * 2);

  /** the skis change hands: the player's stolen pair, the NPC drawn without */
  const takeFrom = (s: SimState, b: Body): StolenSkis => {
    const id = 900000 + (++seq % 99999);
    const m = isBoard(b) ? { itemId: id, ...skiLabel(id, true) } : b.kind === "kid" ? { ...KID_SKIS, itemId: id } : { ...pick(SKIS), itemId: id };
    if (s.stats.hasSkis)
      setCarried(s, m); // your own pair stays yours (Q); this one is carried
    else {
      driveOf(s).skis = m;
      s.stats.hasSkis = true;
    }
    strip(b, s);
    grudges.push({ b, id, t: now });
    api.victim = b;
    audio.play("steal", null, { gain: 0.7 });
    if (carriedOf(s) && !hinted) hintDue = true;
    return m;
  };

  const strip = (b: Body, s: SimState) => {
    const q = b as B;
    if (q.look) skiless.add(q.look);
    const o = ownerOf(b);
    if (o === "ped") q.carry = false;
    else if (o === "stander") q.skis = false;
    else if (o === "skier") {
      // on foot now: the run-out walk (skiers.ts runOut, out 3), away from the thief; despawns once unseen
      const p = s.player;
      let ux = b.x - p.x,
        uz = b.z - p.z;
      const l = Math.hypot(ux, uz) || 1;
      ux /= l;
      uz /= l;
      q.leader = null;
      q.restT = 0;
      q.out = 3;
      q.dest = 0;
      q.legs = 0;
      q.outT = 60;
      q.wallT = 0;
      q.wx = b.x;
      q.wz = b.z;
      q.gx = b.x + ux * 45;
      q.gz = b.z + uz * 45;
    }
  };

  // The first carried pair of the session gets a lesser line after the robbery's own toast: what to do with it.
  // The worn pair needs none (the prompt line offers Q). Touch has no Hold Q: there it is the HANDS fan slot.
  let hinted = false,
    hintDue = false;
  const CARRY_HINT: Toast = TOUCH
    ? { text: "A stolen pair rides along beside yours: the guy behind the shop buys skis, or drop it from HANDS.", kind: "info", after: true }
    : {
        text: "A stolen pair rides along beside yours: the guy behind the shop buys skis, or hold Q to drop it.",
        html: "A stolen pair rides along beside yours: the guy behind the shop buys skis, or hold <kbd>Q</kbd> to drop it.",
        kind: "info",
        after: true,
      };

  const giveBack = (b: Body) => {
    const q = b as B;
    if (q.look) skiless.delete(q.look);
    const o = typeof q.carry === "boolean" && typeof q.sled === "boolean" ? "ped" : typeof q.sk === "string" ? "stander" : null;
    if (o === "ped") q.carry = true;
    else if (o === "stander") q.skis = true;
    // a skier keeps walking off, skis back on the shoulder (out 3 draws them there)
  };

  // ------------------------------------------------------------------ targets

  /** knocked down (fight) or wiped out (a slope skier's fall) within reach */
  const downTarget = (s: SimState): Body | null => {
    if (!canTake(s, true)) return null;
    const p = s.player;
    let best: Body | null = null,
      bd = 2.2;
    for (const b of npcs.bodies) {
      if (!hasSkis(b)) continue;
      const down = b.fight ? b.fight.mode === "down" : ((b as B).fallT ?? 0) > 0;
      if (!down) continue;
      const dd = Math.hypot(b.x - p.x, b.z - p.z);
      if (dd < bd) {
        bd = dd;
        best = b;
      }
    }
    return best;
  };

  /** the pickpocket prompt's own person (crime:pickpocket at()), if they carry skis */
  const snatchTarget = (s: SimState, pp: ContextAction): Body | null => {
    if (!canTake(s) || !pp.at) return null;
    let at: { x: number; z: number } | null = null;
    try {
      at = pp.at(s);
    } catch {
      at = null;
    }
    if (!at) return null;
    for (const b of npcs.bodies) if (b.x === at.x && b.z === at.z) return !b.fight && b.kind !== "kid" && hasSkis(b) ? b : null;
    return null;
  };

  /** the Talk prompt's person, if they carry skis and you have a weapon out (or flattened them recently) */
  const threatTarget = (s: SimState): Body | null => {
    if (!canTake(s)) return null;
    const p = s.player;
    const n = npcs.talkTarget(p.x, p.z, p.yaw);
    const b = n?.body;
    if (!b || b.fight || b.kind === "kid" || !hasSkis(b)) return null;
    const t = beaten.get(b);
    return s.crime?.weapon || (t !== undefined && now - t < BEATEN_S) ? b : null;
  };

  // ------------------------------------------------------------------ the three ways

  const takeDown = (s: SimState, b: Body, c: Command[]) => {
    const kid = b.kind === "kid";
    const label = nameOf(b);
    const m = takeFrom(s, b);
    const h = (kid ? 26 : 10) + witnesses(b);
    heat(c, h, kid ? "taking a child's skis" : `taking a ${label}'s ${gear(b)}`);
    say(b, kid ? "MUMMY! He took my skis!" : pick(DOWN_SAD));
    const fallen = !b.fight;
    toast(
      s,
      kid
        ? `You take a child's ${m.label}, cartoon reindeer and all. A ski school files a report, in triplicate.`
        : fallen
          ? `You pick the ${m.label} out of the snow before the ${label} can. Finders keepers (it's not).`
          : `You pull the ${m.label} off the dazed ${label}.`,
      kid ? "bad" : "drunk",
    );
    api.stats.took++;
    api.last = { how: "down", ok: true, heat: h, label: m.label, d: Math.hypot(b.x - s.player.x, b.z - s.player.z) };
  };

  const snatch = (s: SimState, b: Body, c: Command[]) => {
    const st = s.stats;
    const label = nameOf(b);
    const chance = Math.max(
      0.15,
      Math.min(0.8, 0.55 - st.intox * 0.004 + (b.drunk ?? 0) * 0.25 - (b.role === "local" ? 0.1 : 0) - (s.player.speed > 2 ? 0.1 : 0)),
    );
    if (rnd() < chance) {
      const m = takeFrom(s, b);
      const h = 12 + witnesses(b);
      npcs.provoke(b, pick(SNATCHED), 0.5);
      heat(c, h, `snatching a ${label}'s ${gear(b)}`);
      toast(s, `You yank the ${m.label} off the ${label}'s shoulder and leg it.`, "bad");
      api.stats.snatched++;
      api.last = { how: "snatch", ok: true, chance, heat: h, label: m.label, d: Math.hypot(b.x - s.player.x, b.z - s.player.z) };
      return;
    }
    const h = 8 + witnesses(b);
    npcs.provoke(b, pick(HOLD_ON), 0.7);
    heat(c, h, `trying to snatch a ${label}'s ${gear(b)}`);
    toast(s, `The ${label} holds on to their ${gear(b)} like a koala. Tug of war: lost.`, "bad");
    api.stats.snatchFailed++;
    api.last = { how: "snatch", ok: false, chance, heat: h, label: "", d: Math.hypot(b.x - s.player.x, b.z - s.player.z) };
  };

  const threaten = (s: SimState, b: Body, c: Command[]) => {
    const w = s.crime?.weapon?.id ?? null;
    const label = nameOf(b);
    const gun = !!w && isGun(w);
    const silly = !!w && SILLY.includes(w);
    const chance = Math.max(0.1, Math.min(0.97, (gun ? 0.95 : w ? (silly ? 0.35 : 0.75) : 0.85) - (b.drunk ?? 0) * 0.25 - (b.role === "local" ? 0.1 : 0)));
    if (rnd() < chance) {
      const m = takeFrom(s, b);
      const h = (gun ? 35 : w ? (silly ? 10 : 25) : 14) + witnesses(b);
      say(b, pick(HAND_OVER));
      npcs.brawl.scare(b, 8); // hands them over and runs (fight2 flee)
      heat(c, h, gun ? "armed robbery (skis)" : w ? "robbing a skier at weapon-point" : "shaking down a skier");
      toast(
        s,
        w
          ? `You wave ${WEAPONS[w].a} meaningfully. The ${label} hands over the ${m.label} and backs away.`
          : `The ${label} remembers the last round and hands over the ${m.label} without a word.`,
        "bad",
      );
      api.stats.threatened++;
      api.last = { how: "threat", ok: true, chance, heat: h, label: m.label, d: Math.hypot(b.x - s.player.x, b.z - s.player.z) };
      return;
    }
    const h = 8 + witnesses(b);
    npcs.provoke(b, pick(REFUSE), 0.8);
    heat(c, h, "threatening a skier");
    toast(s, silly ? `The ${label} looks at ${WEAPONS[w!].a}, then at you. "No." Then it gets physical.` : `The ${label} is not impressed. Not at all.`, "bad");
    api.stats.threatFailed++;
    api.last = { how: "threat", ok: false, chance, heat: h, label: "", d: Math.hypot(b.x - s.player.x, b.z - s.player.z) };
  };

  // ------------------------------------------------------------------ actions

  registerAction({
    id: "skirob:take",
    priority: PRIORITY.pickUp - 5, // just above crime:rob (their wallet is the next E)
    label: (s) => {
      const b = downTarget(s);
      if (!b) return null;
      return b.kind === "kid" ? `Take the kid's ${gear(b)}` : `Take the ${nameOf(b)}'s ${gear(b)}`;
    },
    at: (s) => {
      const b = downTarget(s);
      return b ? { x: b.x, z: b.z } : null;
    },
    run: (s, c) => {
      const b = downTarget(s);
      if (!b) return false;
      takeDown(s, b, c);
      return true;
    },
  });

  /** Hold variants on existing actions (src/crime/holdVariant.ts): present only while they have someone to rob. */
  const stillThere = (s: SimState, b: Body): boolean => !b.fight && hasSkis(b) && canTake(s) && Math.hypot(b.x - s.player.x, b.z - s.player.z) < LUNGE_M;
  const missed = (s: SimState, b: Body): void => toast(s, `Too slow: the ${nameOf(b)} has wandered off with their ${gear(b)}.`, "info");
  const decorate = (a: ContextAction, target: (s: SimState) => Body | null, label: (b: Body) => string, act: (s: SimState, b: Body, c: Command[]) => void) =>
    addHoldVariant<Body>(a, { target, stillThere, label, act, missed }, getState);

  const decorateAll = () => {
    decorated = true;
    const pp = actionById("crime:pickpocket");
    if (pp)
      decorate(
        pp,
        (s) => snatchTarget(s, pp),
        (b) => `Snatch the ${gear(b)} and run`,
        snatch,
      );
    const talk = actionById("talk");
    if (talk) decorate(talk, threatTarget, (b) => `Demand their ${gear(b)}`, threaten);
    // the fence buys the carried pair first (your worn stolen pair, if any, is the next E: crime.ts / sim fence)
    const fence = actionById("crime:fence");
    if (fence) {
      const label0 = fence.label.bind(fence),
        run0 = fence.run.bind(fence);
      fence.label = (s) => {
        const l = label0(s),
          m = carriedOf(s);
        return l !== null && m ? `Sell the ${m.label} to the guy in the tracksuit` : l;
      };
      fence.run = (s, c) => {
        const m = carriedOf(s);
        if (!m || label0(s) === null) return run0(s, c);
        const price = Math.round((m.kind === "race" ? 90 : m.kind === "board" ? 70 : m.kind === "kids" ? 25 : 55) * (0.8 + Math.random() * 0.4));
        setCarried(s, null);
        c.push({
          type: "crime",
          cmd: {
            a: "gain",
            amount: price,
            crime: true,
            heat: 6,
            reason: "fencing stolen skis",
            text: `"Nice. Very nice." He hands you €${price} for the ${m.label}. Nobody saw anything. Especially not you.`,
          },
        });
        audio.play("cash", null, { gain: 0.6 });
        return true;
      };
    }
    // Hold Q (the quiet put-down on the skis action) ditches the carried pair in the snow first
    const skisQ = actionById("skis");
    if (skisQ) {
      let hold0 = skisQ.hold,
        holdLabel0 = skisQ.holdLabel;
      const hold = (s: SimState) => void ditch(s);
      Object.defineProperty(skisQ, "hold", { configurable: true, get: () => (canDitch(getState()) ? hold : hold0), set: (v) => (hold0 = v) });
      Object.defineProperty(skisQ, "holdLabel", {
        configurable: true,
        get: () => (canDitch(getState()) ? () => "" : holdLabel0),
        set: (v) => (holdLabel0 = v),
      });
    }
  };

  const canDitch = (s: SimState) => !!carriedOf(s) && !s.interior && (s.player.mode === "walk" || stoppedOnSkis(s));
  /** the carried pair goes in the snow in front of you, where E picks it up again */
  const ditch = (s: SimState): void => {
    const m = carriedOf(s);
    if (!m || !canDitch(s)) return;
    const p = s.player,
      fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    const c = carryOf(s);
    c.ground.push({ id: c.nextId++, kind: "skis", x: p.x + fx * 1.1, y: p.y, z: p.z + fz * 1.1, yaw: p.yaw + Math.PI / 2, t: s.time, day: day(s), stolen: m });
    if (c.ground.length > 40) c.ground.shift();
    setCarried(s, null);
    toast(s, `You ditch the ${m.label} in the snow. Unattended skis in Lapland… bold.`);
  };
  // the same on the equipment wheel, the only way to do it on touch; shown only while you carry a pair
  const NO_SLOTS: EquipSlot[] = [];
  const ditchNow = () => ditch(getState());
  wheels.equipExtras.push((s) => {
    const m = carriedOf(s);
    if (!m) return NO_SLOTS;
    const ok = canDitch(s);
    // "skis in the snow" in the label: the touch fan picks its icon from the words (the put-down arrow)
    return [{ icon: "⛷️", label: "Stolen skis in the snow", sub: ok ? `ditch the ${m.label}` : "not here", group: "skis", disabled: !ok, run: ditchNow }];
  });

  /** a stolen pair lying in the snow while you have your own: E carries it (sim pick-up only takes skis with none) */
  const groundPair = (s: SimState) => {
    if (!s.stats.hasSkis || carriedOf(s) || s.interior || (s.player.mode !== "walk" && !stoppedOnSkis(s))) return null;
    const p = s.player;
    let best = null as null | ReturnType<typeof carryOf>["ground"][number],
      bd = REACH;
    for (const g of s.carry?.ground ?? []) {
      if (g.kind !== "skis" || !g.stolen) continue;
      const dd = Math.hypot(g.x - p.x, g.z - p.z);
      if (dd < bd) {
        bd = dd;
        best = g;
      }
    }
    return best;
  };
  registerAction({
    id: "skirob:pickup",
    priority: PRIORITY.pickUp - 6,
    label: (s) => {
      const g = groundPair(s);
      return g ? `Pick up the ${g.stolen!.label}` : null;
    },
    at: (s) => groundPair(s),
    run: (s) => {
      const g = groundPair(s);
      if (!g) return false;
      const c = carryOf(s);
      c.ground = c.ground.filter((q) => q !== g);
      setCarried(s, g.stolen!);
      toast(s, `You pick up the ${g.stolen!.label} again. Still not yours.`);
      return true;
    },
  });

  // per frame: who got knocked down (threats work on them for a while), victims taking their skis back
  npcs.extras.push((c: Ctx) => {
    now = c.time;
    if (!decorated) decorateAll(); // after the social menu decorated talk (src/social/npcs.ts)
    // the robbery's own toast has reached the HUD (the sim's events are drained every frame): the hint queues behind it
    if (hintDue && !getState().events.length) {
      hintDue = false;
      hinted = true;
      notice(CARRY_HINT);
    }
    for (const b of npcs.bodies) if (b.fight?.mode === "down") beaten.set(b, now);
    if (!grudges.length) return;
    const s = getState();
    const held = carriedOf(s);
    const worn = s.drive?.skis?.itemId ?? -1;
    for (let i = grudges.length - 1; i >= 0; i--) {
      const g = grudges[i];
      const carried = held && held.itemId === g.id ? held : null;
      if ((!carried && g.id !== worn) || now - g.t > GRUDGE_S) {
        grudges.splice(i, 1);
        continue;
      }
      const b = g.b;
      if ((s.brawl?.downT ?? 0) > 0 && b.fight?.mode === "angry" && Math.hypot(b.x - s.player.x, b.z - s.player.z) < 3) {
        let lab: string;
        if (carried) {
          lab = carried.label;
          setCarried(s, null);
        } else {
          const dd = driveOf(s);
          lab = dd.skis?.label ?? "skis";
          dd.skis = null;
          s.stats.hasSkis = false;
          if (s.player.mode === "ski") s.player.mode = "walk";
        }
        giveBack(b);
        say(b, "Mine. MINE.");
        toast(s, `While you see stars, the ${nameOf(b)} pries the ${lab} out of your hands. Karma has excellent timing.`, "bad");
        api.stats.takenBack++;
        grudges.splice(i, 1);
      }
    }
  });

  (window as unknown as { __leviSkirob?: unknown }).__leviSkirob = {
    api,
    /** NPCs within r m that still have skis (tests): [x, z, owner, role, fightMode, fallen] */
    carriers: (r = 40) => {
      const p = getState().player;
      return npcs.bodies
        .filter((b) => hasSkis(b) && Math.hypot(b.x - p.x, b.z - p.z) < r)
        .map((b) => ({ x: b.x, z: b.z, yaw: b.yaw, owner: ownerOf(b), role: b.role, fight: b.fight?.mode ?? null, fallen: ((b as B).fallT ?? 0) > 0 }));
    },
    skiless: (b: Body) => !!(b as B).look && skiless.has((b as B).look!),
    carried: () => carriedOf(getState()),
  };
}
