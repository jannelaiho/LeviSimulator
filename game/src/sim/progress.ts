/**
 * Character development: skills that level slowly with use, small capped bonuses, outfit
 * rewards. Plain serialisable data in an optional `prog` field on SimState (old saves simply lack it),
 * so it travels with the character's save and recovery code.
 *
 * Everything is observed from what the step already did (counters on SimState + the step's commands),
 * so no other sim module has to report to it:
 *   const pre = progressBefore(s);  ...step...  progressAfter(s, pre, commands, dt);
 *
 * Bonuses (t = level / 10, all deterministic, all small):
 *   Skiing      a touch less drag on skis (≤ +2 %/s of speed), +≤25 % trick points
 *   Party       ≤ 20 % of every intoxication rise shrugged off
 *   Brawling    ≤ +2 m/s "run-up" behind each blow (more knockback + damage; src/player/brawl.ts)
 *   Fishing     a longer strike window on a bite (src/minigames/iceFishing.ts)
 *   Darts       ≤ 20 % less aim scatter (src/interiors/darts.ts)
 *   Mölkky      ≤ 20 % less throw scatter (src/minigames/molkky.ts)
 *   Reputation  ≤ 10 % back on purchases; regulars greet you
 */
import { styleOf } from "./tricks";
import { toast } from "./state";
import { SHOP_LOOKS } from "../shop/looks";
import type { Command, SimState } from "./types";

export type SkillId = "ski" | "party" | "brawl" | "fish" | "darts" | "molkky" | "rep";
export const SKILLS: { id: SkillId; name: string; how: string; bonus: (t: number) => string }[] = [
  { id: "ski", name: "Skiing", how: "metres on skis, tricks", bonus: (t) => `+${Math.round(t * 2 * 10) / 10}% glide · +${Math.round(t * 25)}% trick points` },
  { id: "party", name: "Party", how: "drinks", bonus: (t) => `${Math.round(t * 20)}% higher tolerance` },
  { id: "brawl", name: "Brawling", how: "punches landed, arm wrestling", bonus: (t) => `+${Math.round(t * 20)}% punch weight` },
  { id: "fish", name: "Fishing", how: "fish caught", bonus: (t) => `+${Math.round(t * 40)}% strike window` },
  { id: "darts", name: "Darts", how: "darts games", bonus: (t) => `${Math.round(t * 20)}% steadier aim` },
  { id: "molkky", name: "Mölkky", how: "mölkky games", bonus: (t) => `${Math.round(t * 20)}% steadier throw` },
  { id: "rep", name: "Reputation", how: "quests, helping out", bonus: (t) => `${Math.round(t * 10)}% regulars' discount` },
];
export const MAX_LEVEL = 10;

export const xpFor = (lvl: number): number => Math.round(100 * Math.pow(lvl, 1.6));
export function levelOf(xp: number): number {
  let l = 0;
  while (l < MAX_LEVEL && xp >= xpFor(l + 1)) l++;
  return l;
}

export const REWARDS: { id: string; name: string; need: string; ok: (s: SimState, p: ProgState) => boolean }[] = [
  { id: "gold_suit", name: "Golden one-piece", need: "Skiing 5", ok: (_s, p) => levelOf(p.xp.ski) >= 5 },
  { id: "fur_hat", name: "Reindeer-fur hat", need: "5 quests or Reputation 3", ok: (s, p) => questTotal(s) >= 5 || levelOf(p.xp.rep) >= 3 },
  { id: "leather", name: "Bouncer's leather jacket", need: "Brawling 4", ok: (_s, p) => levelOf(p.xp.brawl) >= 4 },
  { id: "party_scarf", name: "Gold-thread party scarf", need: "Party 4", ok: (_s, p) => levelOf(p.xp.party) >= 4 },
  { id: "angler", name: "Angler's olive parka", need: "Fishing 3", ok: (_s, p) => levelOf(p.xp.fish) >= 3 },
  { id: "league", name: "Pub-league jacket", need: "Darts 3", ok: (_s, p) => levelOf(p.xp.darts) >= 3 },
  { id: "birch", name: "Birch-bark beanie", need: "Mölkky 3", ok: (_s, p) => levelOf(p.xp.molkky) >= 3 },
  // unlocked only by claiming an achievement reward (src/achievements), never by this loop
  { id: "achv_gold_skis", name: "Trophy skis", need: "Achievement: Vertical Tourist, gold", ok: () => false },
  { id: "achv_gold_beanie", name: "Gold beanie", need: "Achievement: Terminal Tourist, gold", ok: () => false },
  { id: "achv_bib", name: "Race-bib jacket", need: "Achievement: Send It", ok: () => false },
  { id: "achv_aurora_scarf", name: "Aurora scarf", need: "Achievement: Green Sky Thinking", ok: () => false },
  { id: "achv_sauna_hat", name: "Sauna hat, outdoor edition", need: "Achievement: Ice-hole Habit, silver", ok: () => false },
  { id: "achv_poro_parka", name: "Poro-brown parka", need: "Achievement: Lift Spotter, gold", ok: () => false },
  { id: "achv_hivis", name: "Hi-vis of shame", need: "Achievement: Known to the Poliisi, silver", ok: () => false },
  { id: "gift_fire_skis", name: "Founding Tester fire skis", need: "A gift code", ok: () => false },
  { id: "gift_fire_overalls", name: "Founding Tester fire overalls", need: "A gift code", ok: () => false },
  { id: "gift_fire_beanie", name: "Founding Tester fire beanie", need: "A gift code", ok: () => false },
  { id: "achv_midnight", name: "Midnight suit", need: "Achievement: Fell Top After Dark", ok: () => false },
  // dropped by photographing the Yeti (src/yeti), never by this loop
  { id: "yeti_parka", name: "Yeti-fur parka", need: "Photograph the Yeti", ok: () => false },
  { id: "yeti_hat", name: "Yeti-fur hat", need: "Rare drop when photographing the Yeti", ok: () => false },
  { id: "yeti_scarf", name: "Yeti-fur scarf", need: "Rare drop when photographing the Yeti", ok: () => false },
  // granted by finishing Pirjo's Local Legend arc (src/legend), never by this loop
  { id: "legend_ski_school", name: "Ski school jacket", need: "Pirjo's story, Demo day", ok: () => false },
  { id: "legend_mokki_hat", name: "Mökki host sauna hat", need: "Teemu's story, Sauna night", ok: () => false },
  { id: "legend_concierge_scarf", name: "Concierge scarf", need: "Sanna's story, Hotel inspection", ok: () => false },
  { id: "legend_souvenir_hat", name: "Souvenir bobble hat", need: "Günther's story, Farewell night", ok: () => false },
  { id: "legend_sculptor_smock", name: "Sculptor's smock", need: "Veikko's story, Gallery opening", ok: () => false },
  { id: "legend_herder_coat", name: "Herder's wool coat", need: "Jouni's story, Poro parade", ok: () => false },
  { id: "legend_safari_suit", name: "Safari guide suit", need: "Raimo's story, Campfire safari", ok: () => false },
  // bought at a ski rental counter (src/shop), never by this loop
  ...SHOP_LOOKS.map((l) => ({ id: l.id, name: l.name, need: `Ski rental counter, €${l.price}`, ok: () => false })),
];

export interface ProgState {
  v: 1;
  xp: Record<SkillId, number>;
  seen: { dist: number; drinks: number; quests: number; happen: number };
  unlocked: string[];
}
type PS = SimState & { prog?: ProgState; quests?: { total?: number }; happenings?: { done?: string[] } };

const questTotal = (s: SimState): number => (s as PS).quests?.total ?? 0;
const happenTotal = (s: SimState): number => ((s as PS).happenings?.done ?? []).filter((k) => !/:(a|s|e|go|res)$/.test(k)).length;

export function progOf(s: SimState): ProgState {
  const x = s as PS;
  if (!x.prog) {
    x.prog = {
      v: 1,
      xp: { ski: 0, party: 0, brawl: 0, fish: 0, darts: 0, molkky: 0, rep: 0 },
      seen: { dist: s.record.distanceSkied, drinks: s.record.drinks, quests: questTotal(s), happen: happenTotal(s) },
      unlocked: [],
    };
  }
  const p = x.prog;
  for (const k of SKILLS) if (!Number.isFinite(p.xp[k.id])) p.xp[k.id] = 0;
  return p;
}

export const skillLevel = (s: SimState, id: SkillId): number => levelOf(progOf(s).xp[id]);
/** 0..1 */
export const skillT = (s: SimState | null | undefined, id: SkillId): number => (s ? skillLevel(s, id) / MAX_LEVEL : 0);

export const punchBonus = (s: SimState | null | undefined): number => 2 * skillT(s, "brawl");
export const aimMul = (s: SimState | null | undefined, id: "darts" | "molkky"): number => 1 - 0.2 * skillT(s, id);
export const biteMul = (s: SimState | null | undefined): number => 1 + 0.4 * skillT(s, "fish");

export interface ProgPre {
  intox: number;
  money: number;
  chain: number;
  combo: number;
  lastT: number;
}

export function progressBefore(s: SimState): ProgPre {
  const st = styleOf(s);
  return { intox: s.stats.intox, money: s.stats.money, chain: st.chain, combo: st.combo, lastT: st.lastT };
}

const LEVEL_LINES: Record<SkillId, string> = {
  ski: "a little more glide, a little more style.",
  party: "the room spins a bit slower.",
  brawl: "your fists have opinions now.",
  fish: "you feel the bite a beat sooner.",
  darts: "the board holds a bit stiller.",
  molkky: "the pins look closer.",
  rep: "people nod at you in the street.",
};
const REGULAR_LINES = [
  '"Oh, it\'s you again. The usual?"',
  '"Our favourite tourist! Mind the step this time."',
  '"Saved your stool. Nobody else wanted it."',
  '"Back already? Respect."',
];

function gain(s: SimState, p: ProgState, id: SkillId, xp: number): void {
  if (!(xp > 0)) return;
  const before = levelOf(p.xp[id]);
  p.xp[id] = Math.round((p.xp[id] + xp) * 100) / 100;
  const after = levelOf(p.xp[id]);
  if (after > before) {
    const name = SKILLS.find((k) => k.id === id)!.name;
    toast(s, `${name} ${after}: ${LEVEL_LINES[id]}`, "good");
  }
}

export function progressAfter(s: SimState, pre: ProgPre, commands: Command[], dt: number): void {
  const p = progOf(s);
  const pl = s.player;
  const st = s.stats;

  const dist = s.record.distanceSkied - p.seen.dist;
  if (dist >= 50) {
    const n = Math.floor(dist / 50);
    p.seen.dist += n * 50;
    gain(s, p, "ski", n);
  } else if (dist < 0) p.seen.dist = s.record.distanceSkied;
  const drinks = s.record.drinks - p.seen.drinks;
  if (drinks > 0) gain(s, p, "party", drinks * 15);
  p.seen.drinks = s.record.drinks;
  const q = questTotal(s) - p.seen.quests;
  if (q > 0) gain(s, p, "rep", q * 70);
  p.seen.quests = questTotal(s);
  const h = happenTotal(s) - p.seen.happen;
  if (h > 0) gain(s, p, "rep", h * 20);
  p.seen.happen = happenTotal(s);

  const sty = styleOf(s);
  if (sty.lastT !== pre.lastT && sty.combo > 0) {
    const pts = sty.combo > pre.combo && sty.combo > 1 ? sty.chain - pre.chain : sty.chain;
    if (pts > 0) {
      const extra = Math.round(pts * 0.25 * skillT(s, "ski"));
      if (extra > 0) {
        sty.chain += extra;
        sty.today = Math.max(sty.today, sty.chain);
        sty.best = Math.max(sty.best, sty.chain);
      }
      gain(s, p, "ski", pts / 12);
    }
  }

  for (const c of commands) {
    if (c.type === "brawl" && c.cmd.a === "landed" && c.cmd.hit) gain(s, p, "brawl", c.cmd.knockedDown ? 25 : 10);
    else if (c.type === "bargame") {
      if (c.game === "darts")
        gain(s, p, "darts", c.outcome === "win" ? 60 : c.outcome === "lose" ? 25 : c.outcome === "practice" ? Math.min(20, (c.n ?? 0) / 15) : 0);
      else gain(s, p, "brawl", c.outcome === "win" ? 30 : c.outcome === "lose" ? 10 : 0);
    } else if (c.type === "minigame") {
      const m = c.cmd;
      if (m.a === "catch") gain(s, p, "fish", 15 + Math.min(30, m.kg * 6));
      else if (m.a === "molkkyEnd" && !m.quit) gain(s, p, "molkky", m.won ? 70 : 25);
    }
  }

  if (st.intox > pre.intox) st.intox -= (st.intox - pre.intox) * 0.2 * skillT(s, "party");
  if (commands.some((c) => c.type === "buy") && st.money < pre.money) {
    const back = Math.round((pre.money - st.money) * 0.1 * skillT(s, "rep") * 100) / 100;
    if (back > 0) st.money += back;
  }
  if (skillLevel(s, "rep") >= 2 && pl.mode === "inside" && commands.some((c) => c.type === "enter")) {
    const i = Math.floor(s.time * 7.13) % (REGULAR_LINES.length * 2);
    if (i < REGULAR_LINES.length) s.venueLine = REGULAR_LINES[i];
  }
  if (pl.mode === "ski" && pl.grounded && !pl.butt && pl.speed > 3) {
    const f = 1 + 0.02 * skillT(s, "ski") * dt;
    pl.vx *= f;
    pl.vy *= f;
    pl.vz *= f;
  }

  for (const r of REWARDS) {
    if (p.unlocked.includes(r.id) || !r.ok(s, p)) continue;
    p.unlocked.push(r.id);
    toast(s, `Unlocked: ${r.name}. Wear it from Profile on your phone (P).`, "good");
  }
}
