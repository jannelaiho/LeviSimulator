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

const SAUNA_GUESTS = 3;

const saunaNight: QuestDef = {
  id: "sauna_night",
  giver: "teemu",
  title: "Sauna night",
  pitch:
    '"Tonight is sauna night. A proper one: first a dip in the ice hole, then a cold lonkero for the host, to go, in your hand. Then bring it to me. The guests are already here. They are very cold."',
  steps: [
    "Take an ice-hole dip: the avanto behind the public sauna (or a lake…)",
    "Buy a lonkero to go at a bar (it stays in your hand)",
    "Bring it to Teemu at the mökki (E)",
  ],
  reward: { money: 80, fun: 40 },
  turnIn: 2,
  story: true,
  tick(r, c) {
    const h = c.s.carry?.hand;
    const has = !!h && h.item === "lonkero" && h.sips > 0;
    if (r.step === 0 && c.plunged) {
      r.step = 1;
      c.toast("The ice hole took your complaints and kept them. Now a lonkero for the host.", "good");
    } else if (r.step === 1 && has) {
      r.step = 2;
      c.toast("Lonkero in hand. Carry it to Teemu's mökki without drinking it.", "good");
    } else if (r.step === 2 && !has) {
      r.step = 1;
      c.toast("The lonkero is gone. Teemu's guests start to look at the sauna door.", "bad");
    }
  },
  extras: (r, c) => {
    if (r.step === 0) return [];
    const t = c.giver("teemu");
    const out: QuestExtra[] = [];
    for (let i = 0; i < SAUNA_GUESTS; i++)
      out.push({ key: `sauna-guest-${i}`, x: t.x - 2.4 + i * 2.2, z: t.z + 3, outfit: "local", role: "local", act: r.step === 2 ? "cheer" : "idle" });
    return out;
  },
  target: (r, c) =>
    r.step === 0
      ? c.places.sauna
        ? { ...c.places.sauna, label: "Public sauna (avanto out back)", icon: "🧊" }
        : null
      : r.step === 1
        ? (() => {
            const b = c.nearestBar();
            return b ? { ...b, label: "Nearest bar (lonkero to go)", icon: "🍺" } : null;
          })()
        : { ...c.giver("teemu"), label: "Teemu's mökki", icon: "🧖" },
  onTurnIn(r, c) {
    if (c.s.carry) c.s.carry.hand = null;
    return '"A host\'s lonkero!" Teemu opens the sauna door. The guests cheer. The sauna is, for once, hot.';
  },
  done: "Sauna night is a success. Eleven guests, one sauna, nobody stuck to the benches.",
};

/** What the inspector is shown: the summit café, the public sauna and a bar, one bit each in the run's k. */
const SIGHTS = 3;
const SIGHT_R = 14;

/** In the venue, or outdoors within sight of it; a world without the place counts as seen. */
function atPlace(c: QCtx, t: { x: number; z: number; id: string } | null): boolean {
  if (!t) return true;
  const p = c.s.player;
  return inVenue(c.s, t.id) || (!c.s.interior && d2(p.x, p.z, t.x, t.z) < SIGHT_R);
}

function markSight(r: QuestRun, c: QCtx, i: number, seen: boolean): void {
  if (!seen || r.k & (1 << i)) return;
  r.k |= 1 << i;
  r.n++;
  c.toast(
    r.n >= SIGHTS ? "The inspector has seen enough. Go and tell Sanna." : `The inspector writes something down (${r.n}/${SIGHTS}).`,
    r.n >= SIGHTS ? "good" : "info",
  );
}

const hotelInspection: QuestDef = {
  id: "hotel_inspection",
  giver: "reception",
  title: "Hotel inspection",
  pitch:
    '"The inspector wants the village, not the hotel. Stand at the summit café, the public sauna and a bar, and they take notes at each from afar. Then tell me how it went."',
  steps: ["Visit the summit café, the public sauna and a bar", "Tell Sanna (E)"],
  reward: { money: 80, fun: 40 },
  turnIn: 1,
  story: true,
  blocked: (c) => (c.places.bars.length < 1 ? '"The village has no bars? The inspector will leave a review about that."' : null),
  tick(r, c) {
    if (r.step !== 0) return;
    markSight(r, c, 0, atPlace(c, c.places.summitCafe));
    markSight(r, c, 1, atPlace(c, c.places.sauna));
    let bar = c.places.bars.length === 0;
    for (const b of c.places.bars) bar ||= atPlace(c, b);
    markSight(r, c, 2, bar);
    if (r.n >= SIGHTS) r.step = 1;
  },
  target: (r, c) => {
    if (r.step > 0) return { ...c.giver("reception"), label: "Talk to Sanna", icon: "🏨" };
    const names = ["Summit café", "Public sauna", "A bar"];
    const sights = [c.places.summitCafe, c.places.sauna, c.places.bars[0] ?? null];
    const p = c.s.player;
    let best: Target | null = null;
    let bd = 1e9;
    for (let i = 0; i < SIGHTS; i++) {
      const t = sights[i];
      if (r.k & (1 << i) || !t) continue;
      const d = d2(p.x, p.z, t.x, t.z);
      if (d < bd) {
        bd = d;
        best = { x: t.x, z: t.z, label: names[i], icon: "📋" };
      }
    }
    return best;
  },
  progress: (r) => (r.step === 0 ? `${r.n} / ${SIGHTS} places shown` : "tell Sanna"),
  onTurnIn: () => '"They loved the sauna. They hated the bar. They loved that they hated it." Sanna pins the review above the desk.',
  done: "The inspector's review is five stars and one sentence about reindeer.",
};

export const FINALES: readonly QuestDef[] = [awardNight, demoDay, saunaNight, hotelInspection];
