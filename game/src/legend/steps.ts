/**
 * Middle steps of the later Local Legend arcs. They are ordinary quests the giver offers on their own, written so a
 * lone player can always finish them (the arcs' older middle steps lean on friends or on the weather), and
 * legend.feature.ts adds them only when the flag is on.
 */
import { GIVERS, type GiverId, type Pt2, type QCtx, type QuestDef, type QuestExtra, type QuestRun, type Target } from "../quests/defs";

const d2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
const giverT = (c: QCtx, id: GiverId, icon: string): Target => ({ ...c.giver(id), label: `Talk to ${GIVERS[id].name}`, icon });

/** metres from the summit that count as having seen the view */
const SUMMIT_R = 40;
/** seconds Veikko's model has to hold still, and metres from him the model may stand */
const POSE_S = 12;
const POSE_R = 10;
/** fence posts Jouni wants checked, and metres from one that count as checking it */
const POSTS = 3;
const POST_R = 6;
/** metres of travel Raimo wants to see */
const RIDE_M = 400;

/** Where post i of a ring around a giver stands: off the road and no higher or lower than the giver by much. */
export function ringSpot(c: QCtx, giver: GiverId, a0: number, frac: number, i: number, rMin: number, rSpan: number, dy: number): Pt2 {
  const g = c.giver(giver);
  const gy = c.world.heightAt(g.x, g.z);
  let first: Pt2 | null = null;
  for (let k = 0; k < 10; k++) {
    const a = a0 + i * 2.09 + k * 0.37;
    const rad = rMin + rSpan * ((frac * 7.31 + i * 0.618 + k * 0.17) % 1);
    const x = g.x + Math.cos(a) * rad;
    const z = g.z + Math.sin(a) * rad;
    first ??= { x, z };
    if (!c.world.isOnRoad(x, z) && Math.abs(c.world.heightAt(x, z) - gy) < dy) return c.free(x, z);
  }
  return c.free(first!.x, first!.z);
}

const summitPostcard: QuestDef = {
  id: "summit_postcard",
  giver: "tourist",
  title: "Postcard from the top",
  pitch:
    '"I promised Bielefeld a postcard from the summit. The gondola costs more than the postcard. Go up, look at the view, come back and describe it. Slowly. In German if you can."',
  steps: ["Get to the summit and look around", "Tell Günther what you saw (E)"],
  reward: { money: 30, fun: 20 },
  turnIn: 1,
  tick(r, c) {
    const p = c.s.player;
    if (r.step === 0 && !c.s.interior && d2(p.x, p.z, c.places.summit.x, c.places.summit.z) < SUMMIT_R) {
      r.step = 1;
      c.toast("The whole valley is down there, dark and tiny. Remember it for Günther.", "good");
    }
  },
  target: (r, c) => (r.step === 0 ? { ...c.places.summit, label: "The summit (the view)", icon: "🏔️" } : giverT(c, "tourist", "✉️")),
  progress: (r) => (r.step === 0 ? "get to the summit" : "tell Günther"),
  onTurnIn: () => '"Dark. Tiny. Big. Cold." Günther writes it all on the postcard and runs out of room at "Cold".',
  done: "The postcard is in the post. It will arrive in Bielefeld in March, if the reindeer are cooperative.",
};

const stillLife: QuestDef = {
  id: "still_life",
  giver: "sculptor",
  title: "Still life, standing",
  pitch: `"My next piece is called 'Visitor Contemplating Snow'. I need a visitor. Stand next to me, ${POSE_S} seconds, no moving. Breathing is allowed. Blinking, in moderation."`,
  steps: [`Stand still next to Veikko for ${POSE_S} s, on foot`],
  reward: { money: 30, fun: 25 },
  tick(r, c) {
    const p = c.s.player;
    const g = c.giver("sculptor");
    const near = p.mode === "walk" && !c.s.interior && d2(p.x, p.z, g.x, g.z) < POSE_R;
    if (!near) {
      r.n = 0;
      return;
    }
    if (c.moved > 0.03 * Math.max(1, c.dt * 60)) {
      if (r.n > 2) c.toast("Veikko groans. You moved. The visitor must be still, like a visitor made of snow.", "info");
      r.n = 0;
      return;
    }
    r.n += c.dt;
    if (r.n >= POSE_S) return "done";
  },
  extras: (r, c) => {
    if (r.n < 3) return [];
    const g = c.giver("sculptor");
    const out: QuestExtra[] = [];
    for (let i = 0; i < 2; i++) out.push({ key: `onlooker-${i}`, x: g.x - 3 + i * 6, z: g.z + 5, outfit: "ski", role: "tourist", act: "phone" });
    return out;
  },
  target: (r, c) => giverT(c, "sculptor", "🗿"),
  progress: (r, c) => {
    const p = c.s.player;
    const g = c.giver("sculptor");
    return d2(p.x, p.z, g.x, g.z) >= POSE_R ? "stand next to Veikko" : r.n > 0 ? `posing… ${r.n.toFixed(0)} / ${POSE_S} s` : "stand still";
  },
  done: "Veikko steps back, squints, and writes 'Visitor Contemplating Snow, 2026' on a plank. You are now exhibited.",
};

/** The fence posts keep their place for the whole run: the ring is drawn from numbers set at the start. */
const postSpot = (r: QuestRun, c: QCtx, i: number): Pt2 => ringSpot(c, "herder", r.a, r.b, i, 70, 60, 40);
const POST_LINES = [
  '"Post one is fine. It is a post. I do not know what you expected."',
  '"The wire is loose here. Rudolf-Pekka was not involved. Probably."',
  '"Counted forty-seven reindeer. Forty-eight. He has a friend now."',
];

const fenceCheck: QuestDef = {
  id: "fence_check",
  giver: "herder",
  title: "The long fence",
  pitch: `"The fence is long and I am one man. Walk it. ${POSTS} places, my cousins wait at each. Say hello, look at the wire. Come back and tell me what is wrong with it. Something is always wrong with it."`,
  steps: [`Check the ${POSTS} fence posts`, "Report to Jouni (E)"],
  reward: { money: 35, fun: 20 },
  turnIn: 1,
  start(r, c) {
    r.a = ((c.s.time * 7.13) % 1) * Math.PI * 2;
    r.b = (c.s.time * 3.77) % 1;
  },
  tick(r, c) {
    if (r.step !== 0) return;
    const p = c.s.player;
    for (let i = 0; i < POSTS; i++) {
      if (r.k & (1 << i)) continue;
      const t = postSpot(r, c, i);
      if (c.s.interior || d2(p.x, p.z, t.x, t.z) > POST_R) continue;
      r.k |= 1 << i;
      r.n++;
      c.sayAt(t.x, t.z, POST_LINES[i], "Jouni's cousin");
      if (r.n >= POSTS) {
        r.step = 1;
        c.toast("Every post checked. Go and tell Jouni. He will say 'Mm'.", "good");
      }
    }
  },
  extras: (r, c) => {
    const out: QuestExtra[] = [];
    if (r.step === 0)
      for (let i = 0; i < POSTS; i++)
        if (!(r.k & (1 << i))) {
          const t = postSpot(r, c, i);
          out.push({ key: `post-${i}`, x: t.x, z: t.z, outfit: "local", role: "local", act: i === 1 ? "point" : "idle" });
        }
    return out;
  },
  target: (r, c) => {
    if (r.step === 1) return giverT(c, "herder", "🦌");
    const p = c.s.player;
    let best: Target | null = null;
    let bd = 1e9;
    for (let i = 0; i < POSTS; i++) {
      if (r.k & (1 << i)) continue;
      const t = postSpot(r, c, i);
      const d = d2(p.x, p.z, t.x, t.z);
      if (d < bd) {
        bd = d;
        best = { ...t, label: "Fence post (a cousin waits)", icon: "🚧" };
      }
    }
    return best;
  },
  progress: (r) => (r.step === 0 ? `${r.n} / ${POSTS} posts checked` : "report to Jouni"),
  onTurnIn: () => '"Mm." Jouni nods, slowly, three times. "Good wire. Bad wire. Good wire." He seems satisfied.',
  done: "The fence has been seen by a stranger. Jouni says it is the most attention it has had in years.",
};

/** Whether the player is on skis or in a snow vehicle: the ways Raimo's guests travel. */
function onSnow(c: QCtx): boolean {
  const p = c.s.player;
  if (p.mode === "ski") return !p.butt;
  const d = c.s.drive;
  if (!d || d.current < 0 || p.mode !== "drive") return false;
  const kind = d.vehicles.find((v) => v.id === d.current)?.kind;
  return kind === "snowmobile" || kind === "kicksled";
}

const testRide: QuestDef = {
  id: "test_ride",
  giver: "guide",
  title: "Safari test ride",
  pitch: `"Before I let you near the guests, one test. ${RIDE_M} metres on skis, a snowmobile or a kicksled. If you fall off, we start again. The guests do that part for free."`,
  steps: [`Cover ${RIDE_M} m on skis, a snowmobile or a kicksled without crashing`],
  reward: { money: 40, fun: 25 },
  tick(r, c) {
    if (c.crashed && r.n > 0) {
      c.toast(`Down at ${Math.round(r.n)} m. Raimo shakes his head from afar. From the start.`, "bad");
      r.n = 0;
      return;
    }
    if (onSnow(c) && !c.s.interior) r.n += c.moved;
    if (r.n >= RIDE_M) return "done";
  },
  target: (r, c) => giverT(c, "guide", "🛷"),
  progress: (r) => `${Math.floor(r.n)} / ${RIDE_M} m clean`,
  done: "Raimo writes 'competent' on your form and then, after thinking, 'for a tourist'.",
};

export const STEP_QUESTS: readonly QuestDef[] = [summitPostcard, stillLife, fenceCheck, testRide];
