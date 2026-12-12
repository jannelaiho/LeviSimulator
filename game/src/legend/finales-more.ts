/**
 * The finale quests of the last four Local Legend arcs (Günther, Veikko, Jouni, Raimo). Like finales.ts they are
 * `story` quests that legend.feature.ts adds only when the flag is on, and every one can be finished alone.
 */
import type { Pt2, QCtx, QuestDef, QuestExtra, QuestRun, Target } from "../quests/defs";
import { GIVERS } from "../quests/defs";
import { ringSpot } from "./steps";

const d2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
const giverT = (c: QCtx, id: "sculptor" | "herder", icon: string): Target => ({ ...c.giver(id), label: `Talk to ${GIVERS[id].name}`, icon });

/** metres from Günther that count as standing with him, and seconds the farewell photo takes */
const PHOTO_R = 6;
const PHOTO_S = 5;
/** metres from the farewell night that count as having brought Günther */
const FAREWELL_R = 14;

/** Where Günther's farewell night is: the Areena, or the front slope base in a world without one. */
const farewell = (c: QCtx): Pt2 => c.places.areena ?? c.places.frontBase;

const GUENTHER_LOST = ['"Hallo? Where is the guide? HALLO?"', '"Too fast! I am carrying a souvenir!"', '"It is dark and I am in a hurry. Please."'];
const RUDOLF_LOST = ['"*Rudolf-Pekka is eating the decorations*"', '"*the reindeer sits down in the road*"'];

const farewellNight: QuestDef = {
  id: "farewell_night",
  giver: "tourist",
  title: "Farewell night",
  pitch:
    '"My bus leaves tomorrow. One night, Lapland, a proper goodbye. Walk me to the Areena, I have told everyone I am a local. Then stand next to me for the photo. I will say you are my guide."',
  steps: ["Walk Günther to the Areena (he follows; don't run off)", `Stand next to Günther for the photo, ${PHOTO_S} s`],
  reward: { money: 80, fun: 40 },
  escort: true,
  story: true,
  start(r, c) {
    const g = c.giver("tourist");
    r.x = g.x;
    r.z = g.z;
  },
  tick(r, c) {
    const f = farewell(c);
    if (r.step === 0) {
      c.follow(r, 5.2, GUENTHER_LOST);
      if (d2(r.x, r.z, f.x, f.z) < FAREWELL_R) {
        r.step = 1;
        r.n = 0;
        c.toast("Günther is at the farewell night. Stand next to him and keep still for the photo.", "good");
      }
      return;
    }
    const p = c.s.player;
    const near = !c.s.interior && d2(p.x, p.z, r.x, r.z) < PHOTO_R && c.moved <= 0.03 * Math.max(1, c.dt * 60);
    r.n = near ? r.n + c.dt : 0;
    if (r.n >= PHOTO_S) return "done";
  },
  extras: (r, c) => {
    if (r.step === 0) return [];
    const out: QuestExtra[] = [];
    for (let i = 0; i < 4; i++)
      out.push({ key: `farewell-${i}`, x: r.x - 3 + i * 2, z: r.z + 3.5, outfit: i % 2 ? "ski" : "local", role: i % 2 ? "tourist" : "local", act: "cheer" });
    return out;
  },
  target: (r, c) => {
    const f = farewell(c);
    return { ...f, label: r.step === 0 ? "Farewell night (with Günther)" : "Stand with Günther", icon: "🎉" };
  },
  progress: (r, c) =>
    r.step === 0
      ? `${Math.round(d2(r.x, r.z, farewell(c).x, farewell(c).z))} m to go${r.k ? " · he lost you! go back" : ""}`
      : `photo… ${r.n.toFixed(0)} / ${PHOTO_S} s`,
  done: 'SNAP. Günther is crying, the whole Areena is waving. "In Bielefeld I will say: this person, this person is Lapland."',
};

/** Critics wait around Veikko's sculptures, and the unveiling needs the player still beside him. */
const CRITICS = 3;
const CRITIC_R = 6;
const UNVEIL_R = 8;
const UNVEIL_S = 8;
const CRITIC_LINES = [
  '"It is a snowman. Is it a snowman? It is a statement about snowmen."',
  '"I came for the sauna and stayed for the sculpture. Is there a sauna?"',
  '"I will write that the snow was, in places, very snow."',
];
const criticSpot = (r: QuestRun, c: QCtx, i: number): Pt2 => ringSpot(c, "sculptor", r.a, r.b, i, 50, 50, 40);

const galleryOpening: QuestDef = {
  id: "gallery_opening",
  giver: "sculptor",
  title: "Gallery opening",
  pitch: `"The gallery opens tonight! The critics are wandering round my sculptures in the dark. Find all ${CRITICS}, tell them to come, then stand beside me for the unveiling. Do not move. Art is stillness."`,
  steps: [`Find the ${CRITICS} critics among Veikko's sculptures`, "Back to Veikko for the unveiling", `Stand beside Veikko for the unveiling, ${UNVEIL_S} s`],
  reward: { money: 80, fun: 40 },
  story: true,
  /** r.t is counted down by the quest system, so the unveiling time lives in r.x */
  start(r, c) {
    r.a = ((c.s.time * 7.13) % 1) * Math.PI * 2;
    r.b = (c.s.time * 3.77) % 1;
  },
  tick(r, c) {
    const p = c.s.player;
    if (r.step === 0) {
      for (let i = 0; i < CRITICS; i++) {
        if (r.k & (1 << i)) continue;
        const t = criticSpot(r, c, i);
        if (c.s.interior || d2(p.x, p.z, t.x, t.z) > CRITIC_R) continue;
        r.k |= 1 << i;
        r.n++;
        c.sayAt(t.x, t.z, CRITIC_LINES[i], "Critic");
        if (r.n >= CRITICS) {
          r.step = 1;
          c.toast("All three critics are on their way to the opening. Go to Veikko.", "good");
        }
      }
      return;
    }
    const g = c.giver("sculptor");
    const near = !c.s.interior && d2(p.x, p.z, g.x, g.z) < UNVEIL_R;
    if (r.step === 1) {
      if (!near) return;
      r.step = 2;
      r.x = 0;
      c.toast("The unveiling begins. Stand still beside Veikko.", "info");
      return;
    }
    if (!near) {
      r.step = 1;
      r.x = 0;
      c.toast("You walked out of the unveiling. The critics frown. Come back to Veikko.", "bad");
      return;
    }
    if (c.moved > 0.03 * Math.max(1, c.dt * 60)) r.x = 0;
    else r.x += c.dt;
    if (r.x >= UNVEIL_S) return "done";
  },
  extras: (r, c) => {
    const out: QuestExtra[] = [];
    if (r.step === 0) {
      for (let i = 0; i < CRITICS; i++)
        if (!(r.k & (1 << i))) {
          const t = criticSpot(r, c, i);
          out.push({ key: `critic-${i}`, x: t.x, z: t.z, outfit: "street", role: "local", act: i === 1 ? "phone" : "point" });
        }
      return out;
    }
    const g = c.giver("sculptor");
    for (let i = 0; i < CRITICS; i++)
      out.push({ key: `critic-${i}`, x: g.x - 3 + i * 3, z: g.z + 4, outfit: "street", role: "local", act: r.step === 2 ? "cheer" : "idle" });
    return out;
  },
  target: (r, c) => {
    if (r.step > 0) return giverT(c, "sculptor", "🗿");
    const p = c.s.player;
    let best: Target | null = null;
    let bd = 1e9;
    for (let i = 0; i < CRITICS; i++) {
      if (r.k & (1 << i)) continue;
      const t = criticSpot(r, c, i);
      const d = d2(p.x, p.z, t.x, t.z);
      if (d < bd) {
        bd = d;
        best = { ...t, label: "A critic (among the sculptures)", icon: "🧐" };
      }
    }
    return best;
  },
  progress: (r) => (r.step === 0 ? `${r.n} / ${CRITICS} critics found` : r.step === 1 ? "go to Veikko" : `unveiling… ${r.x.toFixed(0)} / ${UNVEIL_S} s`),
  done: "The sheet comes off. It is a snowman with a nose. The critics applaud for a long time, mostly to keep warm.",
};

/** metres Rudolf-Pekka must be walked before the village counts, so a giver near the village does not skip the parade */
const PARADE_M = 100;
const PARADE_R = 14;
const HOME_R = 12;

const poroParade: QuestDef = {
  id: "poro_parade",
  giver: "herder",
  title: "Poro parade",
  pitch:
    '"The village has a parade and Rudolf-Pekka has been invited. Do not ask me why. He walks with you if you walk slowly. Take him to the middle of the village, let them look, and bring him home."',
  steps: ["Lead Rudolf-Pekka to the middle of the village", "Bring him home to Jouni"],
  reward: { money: 80, fun: 40 },
  deer: true,
  story: true,
  start(r, c) {
    const g = c.giver("herder");
    r.x = g.x + 2;
    r.z = g.z + 2;
  },
  tick(r, c) {
    const v = c.places.village;
    const g = c.giver("herder");
    const before = r.k;
    c.follow(r, 6, RUDOLF_LOST);
    if (r.step === 0) {
      if (!before && !r.k) r.n += c.moved;
      if (r.n >= PARADE_M && d2(r.x, r.z, v.x, v.z) < PARADE_R) {
        r.step = 1;
        c.toast("The village has seen him. Rudolf-Pekka bows to nobody in particular. Take him home.", "good");
      }
      return;
    }
    if (d2(r.x, r.z, g.x, g.z) < HOME_R) return "done";
  },
  extras: (r, c) => {
    if (r.step !== 0) return [];
    const v = c.places.village;
    const out: QuestExtra[] = [];
    for (let i = 0; i < 3; i++)
      out.push({
        key: `parade-${i}`,
        x: v.x + 4 + i * 2,
        z: v.z + 5,
        outfit: i % 2 ? "ski" : "street",
        role: i % 2 ? "tourist" : "local",
        act: i === 1 ? "phone" : "cheer",
      });
    return out;
  },
  target: (r, c) => (r.step === 0 ? { ...c.places.village, label: "Middle of the village (with Rudolf-Pekka)", icon: "🦌" } : giverT(c, "herder", "🦌")),
  progress: (r, c) =>
    r.step === 0
      ? `${Math.round(d2(r.x, r.z, c.places.village.x, c.places.village.z))} m to the village${r.k ? " · he lost you! go back" : ""}`
      : "bring him home",
  done: 'The parade is over. Rudolf-Pekka walked in front, the whole way. Jouni says "Mm." It is a warm "Mm" again, but with pride.',
};

const CAMP_R = 12;
const CAMP_S = 10;

const campfireSafari: QuestDef = {
  id: "campfire_safari",
  giver: "guide",
  title: "Campfire safari",
  pitch:
    '"The last safari of the season. The guests are already at the camp, I sent them ahead with a map. Ride, ski or trek out there. Then sit by the fire with them. Ten seconds is enough. It is a very good fire."',
  steps: ["Get to the safari camp (marked on the map)", `Sit by the fire with the guests, ${CAMP_S} s`],
  reward: { money: 80, fun: 40 },
  story: true,
  start(r, c) {
    const t = ringSpot(c, "guide", ((c.s.time * 7.13) % 1) * Math.PI * 2, (c.s.time * 3.77) % 1, 0, 200, 90, 45);
    r.x = t.x;
    r.z = t.z;
  },
  tick(r, c) {
    const p = c.s.player;
    const near = !c.s.interior && d2(p.x, p.z, r.x, r.z) < CAMP_R;
    if (r.step === 0) {
      if (!near) return;
      r.step = 1;
      r.n = 0;
      c.toast("The camp is warm and loud. Sit by the fire and keep still.", "good");
      return;
    }
    if (!near) {
      r.step = 0;
      c.toast("You wandered off. The guests are not worried, they have sausages. Come back to the camp.", "bad");
      return;
    }
    if (c.moved > 0.03 * Math.max(1, c.dt * 60)) r.n = 0;
    else r.n += c.dt;
    if (r.n >= CAMP_S) return "done";
  },
  extras: (r) => {
    const out: QuestExtra[] = [];
    for (let i = 0; i < 3; i++)
      out.push({ key: `camp-${i}`, x: r.x - 2 + i * 2, z: r.z + 2.5, outfit: "ski", role: "tourist", act: r.step === 1 ? "cheer" : i === 1 ? "wave" : "idle" });
    return out;
  },
  target: (r) => ({ x: r.x, z: r.z, label: "Safari camp (the guests wait)", icon: "🔥" }),
  progress: (r, c) => (r.step === 0 ? `${Math.round(d2(c.s.player.x, c.s.player.z, r.x, r.z))} m to the camp` : `by the fire… ${r.n.toFixed(0)} / ${CAMP_S} s`),
  done: 'The fire cracks, the guests sing something that is almost Finnish. Raimo counts heads: "All present. A first."',
};

export const FINALES_MORE: readonly QuestDef[] = [farewellNight, galleryOpening, poroParade, campfireSafari];
