/**
 * The new finale quests of the Local Legend arcs. They are ordinary quest definitions marked `story`, so the quest
 * system offers them only while the legend opens them, and legend.feature.ts adds them only when the flag is on.
 */
import type { Pt2, QCtx, QuestDef, QuestExtra, QuestRun, Target } from "../quests/defs";

/** seconds the tasting lasts at Jonna's bar */
const TASTING_S = 40;
/** metres from a judge that counts as finding them */
const FIND_R = 6;
/** metres from Jonna's bar door that still counts as being at the tasting */
const TASTING_R = 14;
/** metres of Pirjo's line to ski clean in front of the crowd */
const DEMO_M = 500;
/** metres from the gondola top that counts as meeting the crowd */
const CROWD_R = 25;
const JUDGES = 3;

const d2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
const inVenue = (s: QCtx["s"], id: string) => s.player.venueId === id || (!!s.interior?.id && s.interior.id.split(":")[0] === id);
const jonnaT = (c: QCtx, icon: string): Target => ({ ...c.giver("bartender"), label: "Jonna's bar", icon });

/** Index of the bar nearest Jonna (hers) in places.bars, then the next nearest bars, where the judges wait. */
let _barsFor: QCtx["places"]["bars"] | null = null;
let _barOrder: number[] = [];
function barOrder(c: QCtx): number[] {
  if (_barsFor !== c.places.bars) {
    const j = c.giver("bartender");
    const bars = c.places.bars;
    _barOrder = bars.map((_, i) => i).sort((a, b) => d2(bars[a].x, bars[a].z, j.x, j.z) - d2(bars[b].x, bars[b].z, j.x, j.z));
    _barsFor = bars;
  }
  return _barOrder;
}

/** Jonna's own bar, or null in a world without bars. */
export function jonnaBar(c: QCtx): { x: number; z: number; id: string } | null {
  const o = barOrder(c);
  return o.length ? c.places.bars[o[0]] : null;
}

/** Where judge i waits: outside one of the bars nearest Jonna's, beside the door. */
function judgeSpot(c: QCtx, i: number): Pt2 | null {
  const o = barOrder(c);
  const b = c.places.bars[o[1 + i]];
  return b ? { x: b.x + 1.5, z: b.z + 1.5 } : null;
}

const JUDGE_LINES = [
  '"A judge? Me? I suppose I am. Is there a free drink involved?"',
  '"I have judged eleven Golden Lonkeros. I remember four."',
  '"Jonna\'s place? Fine. But if the music is jazz, I leave."',
];

const awardNight: QuestDef = {
  id: "award_night",
  giver: "bartender",
  title: "Award night",
  pitch:
    '"Three Golden Lonkero judges are loose in the other bars. Fetch them, then get through the tasting at mine without falling over. The club next door is watching."',
  steps: ["Find the 3 judges outside the other bars", "Get to Jonna's bar", "Stay upright through the tasting"],
  reward: { money: 80, fun: 40 },
  story: true,
  blocked: (c) => (c.places.bars.length < 1 + JUDGES ? '"Not enough bars in this village for a proper award. Shocking."' : null),
  tick(r, c) {
    const p = c.s.player;
    if (r.step === 0) {
      for (let i = 0; i < JUDGES; i++) {
        if (r.k & (1 << i)) continue;
        const t = judgeSpot(c, i);
        if (!t || d2(p.x, p.z, t.x, t.z) > FIND_R || c.s.interior) continue;
        r.k |= 1 << i;
        r.n++;
        c.sayAt(t.x, t.z, JUDGE_LINES[i], "Judge");
        if (r.n >= JUDGES) {
          r.step = 1;
          c.toast("All three judges are on their way to Jonna's. Get there before they get lost in another bar.", "good");
        }
      }
      return;
    }
    const bar = jonnaBar(c);
    if (!bar) return;
    const there = inVenue(c.s, bar.id) || d2(p.x, p.z, bar.x, bar.z) < TASTING_R;
    if (r.step === 1) {
      if (!there) return;
      r.step = 2;
      r.t = TASTING_S;
      c.toast("The tasting begins. Stay on your feet and near the bar until the judges have voted.", "info");
      return;
    }
    if (c.blackout || c.crashed) {
      r.t = TASTING_S;
      c.toast("You went down mid-tasting. The judges pretend not to notice and start the round again.", "bad");
      return;
    }
    if (!there) {
      r.step = 1;
      c.toast("You left the tasting. The judges are confused. Come back to Jonna's bar.", "bad");
      return;
    }
    if (r.t <= 0) return "done";
  },
  extras: (r, c) => {
    const out: QuestExtra[] = [];
    if (r.step === 0) {
      for (let i = 0; i < JUDGES; i++) {
        if (r.k & (1 << i)) continue;
        const t = judgeSpot(c, i);
        if (t) out.push({ key: `judge-${i}`, x: t.x, z: t.z, outfit: "street", role: "local", act: i === 1 ? "phone" : "idle" });
      }
    } else {
      const j = c.giver("bartender");
      for (let i = 0; i < JUDGES; i++)
        out.push({ key: `judge-${i}`, x: j.x + 2 + i * 1.2, z: j.z + 2, outfit: "street", role: "local", act: r.step === 2 ? "cheer" : "idle" });
    }
    return out;
  },
  target: (r, c) => {
    if (r.step > 0) return jonnaT(c, "🏆");
    const p = c.s.player;
    let best: Target | null = null,
      bd = 1e9;
    for (let i = 0; i < JUDGES; i++) {
      if (r.k & (1 << i)) continue;
      const t = judgeSpot(c, i);
      if (!t) continue;
      const d = d2(p.x, p.z, t.x, t.z);
      if (d < bd) {
        bd = d;
        best = { ...t, label: "A Golden Lonkero judge", icon: "🧐" };
      }
    }
    return best;
  },
  progress: (r) => (r.step === 0 ? `${r.n} / ${JUDGES} judges found` : r.step === 1 ? "get to Jonna's bar" : `tasting · ${Math.ceil(r.t)} s left`),
  done: "The Golden Lonkero goes to Jonna's. The club next door turns its music down out of respect, or spite.",
};

const demoDay: QuestDef = {
  id: "demo_day",
  giver: "instructor",
  title: "Demo day",
  pitch: `"Tourists are choosing a ski school at the top of the gondola. Meet them there, then ski ${DEMO_M} metres of my line without crashing. No pressure. All the pressure."`,
  steps: ["Meet the crowd at the top of the gondola", `Ski ${DEMO_M} m without crashing`],
  reward: { money: 80, fun: 40 },
  story: true,
  blocked: (c) => (c.s.stats.hasSkis ? null : '"A ski demo. Without skis. Rental is behind me, I\'ll wait."'),
  tick(r, c) {
    const p = c.s.player;
    if (r.step === 0) {
      const top = c.places.gondolaTop;
      if (!c.s.interior && d2(p.x, p.z, top.x, top.z) < CROWD_R) {
        r.step = 1;
        r.n = 0;
        c.toast(`The crowd is watching. Ski ${DEMO_M} m of Pirjo's line, no crashing.`, "info");
      }
      return;
    }
    if (c.crashed && r.n > 20) {
      c.toast(`Crash at ${Math.round(r.n)} m. The crowd winces. Pirjo signals: from the top again.`, "bad");
      r.n = 0;
      r.step = 0;
      return;
    }
    if (p.mode === "ski" && !p.butt && p.pisteId) r.n += c.moved;
    if (r.n >= DEMO_M) return "done";
  },
  extras: (r: QuestRun, c: QCtx) => {
    if (r.step !== 0) return [];
    const top = c.places.gondolaTop;
    const out: QuestExtra[] = [];
    for (let i = 0; i < 4; i++)
      out.push({ key: `crowd-${i}`, x: top.x + 4 + i * 1.3, z: top.z + 3 - (i % 2), outfit: "ski", role: "tourist", act: i % 2 ? "cheer" : "point" });
    return out;
  },
  target: (r, c) => (r.step === 0 ? { ...c.places.gondolaTop, label: "Demo day crowd (gondola top)", icon: "🎿" } : null),
  progress: (r) => (r.step === 0 ? "meet the crowd at the gondola top" : `${Math.floor(r.n)} / ${DEMO_M} m clean`),
  done: "Clean run in front of the whole crowd. Half of them sign up with Pirjo on the spot.",
};

export const FINALES: readonly QuestDef[] = [awardNight, demoDay];
