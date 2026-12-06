/**
 * Quest data: the quest givers and every quest (solo + co-op). Solo quest logic lives here as small
 * per-quest tick functions over SimState + a few per-frame observations (QCtx) that QuestSystem works
 * out once per frame (drinks bought, flips landed, crashes, ice dips…). Co-op logic: coop.ts.
 */
import { hourOfDay, type SimState } from "../sim";
import { rand } from "../sim/state";
import type { Outfit } from "../npc/look";
import type { Role } from "../npc/talk";
import type { Act } from "../events/actors";
import { liveChain, styleOf } from "../sim/tricks";
import type { World } from "../types";

export type GiverId = "bartender" | "tourist" | "teemu" | "instructor" | "sculptor" | "herder" | "reception" | "guide";

export interface GiverDef {
  name: string;
  /** "Jonna the bartender" style label for prompts */
  label: string;
  outfit: Outfit;
  hello: string[];
  /** said when nothing is left to offer today */
  idle: string;
}

export const GIVERS: Record<GiverId, GiverDef> = {
  bartender: {
    name: "Jonna",
    label: "Jonna (bartender)",
    outfit: "street",
    hello: ['"Moi! Smoke break. Ten minutes. Don\'t tell the boss, I am the boss."', '"You again. Good. I have a job for someone with no shame."'],
    idle: '"Nothing for you right now. Go drink something, you\'re making the place look sober."',
  },
  tourist: {
    name: "Günther",
    label: "Günther (lost tourist)",
    outfit: "ski",
    hello: ['"Hallo! Do you speak human? Everything here is dark and everything is a hotel."', '"My phone died at −20. My map died with it. Can you help?"'],
    idle: '"I am fine now. I have accepted the darkness. Danke."',
  },
  teemu: {
    name: "Teemu",
    label: "Teemu (mökki host)",
    outfit: "local",
    hello: [
      '"Tervetuloa! The sauna is almost warm. Ten more minutes." (He has said this for two hours.)',
      '"My friend! You came! Quick, I need help with a very important thing."',
    ],
    idle: '"Everything is perfect. Sauna in ten minutes."',
  },
  instructor: {
    name: "Pirjo",
    label: "Pirjo (ski instructor)",
    outfit: "ski",
    hello: ['"Knees bent! Oh, you\'re not my student. Want to be?"', '"I have taught 3000 tourists to ski. 2000 of them are still alive."'],
    idle: '"Lesson over. Go practise. Bend the knees."',
  },
  sculptor: {
    name: "Veikko",
    label: "Veikko (snow sculptor)",
    outfit: "local",
    hello: ['"Art is pain. And snow. Mostly snow."', "\"This one is called 'Reindeer Contemplating Taxes'. You like it? You have taste.\""],
    idle: '"Shh. I am sculpting. In my head first."',
  },
  herder: {
    name: "Jouni",
    label: "Jouni (reindeer herder)",
    outfit: "local",
    hello: [
      '"Mm." (A long pause.) "You look like a person who can run in snow."',
      '"Reindeer are smart. Smarter than tourists. Not smarter than me. Usually."',
    ],
    idle: '"Mm. All reindeer present. For now."',
  },
  reception: {
    name: "Sanna",
    label: "Sanna (hotel reception)",
    outfit: "street",
    hello: ['"Good evening! It is always evening. How can I help?"', '"Welcome back! Your room has been cleaned and the minibar has been… restocked."'],
    idle: '"Everything is in order. Enjoy the darkness!"',
  },
  // (content) snowmobile safari guide
  guide: {
    name: "Raimo",
    label: "Raimo (safari guide)",
    outfit: "local",
    hello: [
      '"Arctic Wilderness Xtreme Safari™. Twelve years, zero deaths. Some losses."',
      '"Helmet, visor, mittens. Then you can cry. The tears freeze, so it\'s fine."',
    ],
    idle: '"Safari is over. Everyone is accounted for. I counted twice."',
  },
};

/** Saved per active quest (plain numbers so it serialises). */
export interface QuestRun {
  id: string;
  step: number;
  /** counter (metres, drinks…) */
  n: number;
  /** timer / cooldown */
  t: number;
  /** escort / reindeer position */
  x: number;
  z: number;
  /** misc state (lost flag, bolts…) */
  k: number;
  a: number;
  b: number;
  /** game day accepted */
  day: number;
}

export interface Pt2 {
  x: number;
  z: number;
}

/** Fixed places quests refer to (resolved once from world features in QuestSystem). */
export interface QuestPlaces {
  gondola: Pt2;
  summit: Pt2;
  summitCafe: { x: number; z: number; id: string } | null;
  shop: { x: number; z: number; id: string } | null;
  sauna: { x: number; z: number; id: string } | null;
  frontBase: Pt2;
  areena: Pt2 | null;
  blackTop: Pt2 | null;
  blackPistes: Set<string>;
  /** (content) every bar door, sorted by venue id (bit index for the bar crawl) */
  bars: { x: number; z: number; id: string }[];
  /** (content) top station of the Express gondola */
  gondolaTop: Pt2;
  /** (content) a terrain-park piste, if the map has one */
  funPark: Pt2 | null;
  /** (content) the village centre (village lights) */
  village: Pt2;
}

/** Per-frame observations + helpers handed to quest ticks. */
export interface QCtx {
  s: SimState;
  dt: number;
  world: World;
  places: QuestPlaces;
  giver(id: GiverId): Pt2;
  /** alcoholic drinks counted this frame (sim/party.ts tracker) */
  drinks: number;
  /** metres moved this frame (0 on teleports) */
  moved: number;
  /** went into a yard sale this frame */
  crashed: boolean;
  /** landed a flip this frame: +1 back, -1 front, 0 none */
  landed: number;
  /** ice-hole dip / fell through lake ice this frame */
  plunged: boolean;
  contestWon: boolean;
  selfie: boolean;
  blackout: boolean;
  celebToday: boolean;
  celebPos: Pt2 | null;
  nearestBar(): Pt2 | null;
  toast(text: string, kind?: "info" | "good" | "bad" | "drunk"): void;
  sayAt(x: number, z: number, text: string, who?: string): void;
  /** move a follower (escort / reindeer) towards the player; returns false while it has lost you */
  follow(r: QuestRun, speed: number, lost: string[]): boolean;
  /** (content) northern-lights strength 0..1 right now (render/weather.ts) */
  aurora: number;
  /** (content) push a point out of buildings */
  free(x: number, z: number): Pt2;
}

/** (content) somebody standing around for a quest (drawn with the event actors). */
export interface QuestExtra {
  key: string;
  x: number;
  z: number;
  outfit: Outfit;
  role: Role;
  act: Act;
}

export interface Target {
  x: number;
  z: number;
  label: string;
  icon: string;
}

export interface QuestDef {
  id: string;
  giver: GiverId;
  title: string;
  /** the giver's pitch (dialog line) */
  pitch: string;
  steps: string[];
  reward: { money: number; fun: number };
  /** co-op: minimum players (incl. the host) */
  coop?: { min: number; max?: number };
  /** step index that completes by talking to the giver (E) */
  turnIn?: number;
  /** the giver walks with you (escort) */
  escort?: boolean;
  /** show a reindeer at run.x/z */
  deer?: boolean;
  /** (content) extra people to draw (stranded tourists, the one-booted guest…) */
  extras?(r: QuestRun, c: QCtx): QuestExtra[];
  /** (content) a dropped ski boot lying in the snow here */
  boot?(r: QuestRun): Pt2 | null;
  start?(r: QuestRun, c: QCtx): void;
  tick?(r: QuestRun, c: QCtx): "done" | "fail" | void;
  target?(r: QuestRun, c: QCtx): Target | null;
  progress?(r: QuestRun, c: QCtx): string;
  /** turn-in line (may consume items); returns the giver's thanks */
  onTurnIn?(r: QuestRun, c: QCtx): string;
  /** reason the quest can't be accepted right now */
  blocked?(c: QCtx): string | null;
  done: string;
}

const d2 = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
const giverT = (c: QCtx, id: GiverId, icon = "❗"): Target => ({ ...c.giver(id), label: `Talk to ${GIVERS[id].name}`, icon });
const inVenue = (s: SimState, id: string) => s.player.venueId === id || (!!s.interior?.id && s.interior.id.split(":")[0] === id);

export const QUESTS: QuestDef[] = [
  // ------------------------------------------------------------------ Günther, the lost tourist
  {
    id: "lost_tourist",
    giver: "tourist",
    title: "Lost in Sirkka",
    pitch: '"I am looking for the gondola for TWO HOURS. Please, walk me there? Slowly. My legs are frozen in the shape of a chair."',
    steps: ["Walk Günther to the Express gondola. He follows you; don't run off."],
    reward: { money: 40, fun: 15 },
    escort: true,
    start(r, c) {
      const g = c.giver("tourist");
      r.x = g.x;
      r.z = g.z;
    },
    tick(r, c) {
      c.follow(r, 5.2, ['"Hallo? HALLO? Wait for me!"', '"Too fast! I am German, not Finnish!"', '"Where did you go? It\'s so DARK."']);
      if (d2(r.x, r.z, c.places.gondola.x, c.places.gondola.z) < 16) return "done";
    },
    target: (r, c) => ({ ...c.places.gondola, label: "Express gondola (with Günther)", icon: "🚡" }),
    progress: (r, c) => `${Math.round(d2(r.x, r.z, c.places.gondola.x, c.places.gondola.z))} m to go${r.k ? " · he lost you! go back" : ""}`,
    done: 'Günther hugs the gondola station. Then you. "Danke! I will tell everyone in Bielefeld about you."',
  },
  // ------------------------------------------------------------------ Teemu at the mökki
  {
    id: "lonkero",
    giver: "teemu",
    title: "Lonkero emergency",
    pitch: '"Disaster. The sauna is warming and the fridge is EMPTY. Bring me one lonkero. To go, in your hand, from any bar. Do NOT drink it."',
    steps: ["Buy a lonkero to go at a bar (it stays in your hand)", "Bring it to Teemu at the mökki (E)"],
    reward: { money: 25, fun: 12 },
    turnIn: 1,
    tick(r, c) {
      const h = c.s.carry?.hand;
      const has = !!h && h.item === "lonkero" && h.sips > 0;
      if (r.step === 0 && has) {
        r.step = 1;
        c.toast("Lonkero acquired. Now carry it to Teemu. Your hand is a sacred vessel.", "good");
      } else if (r.step === 1 && !has) {
        r.step = 0;
        c.toast("The lonkero is gone. Somewhere, Teemu felt a disturbance.", "bad");
      }
    },
    target: (r, c) =>
      r.step === 0
        ? (() => {
            const b = c.nearestBar();
            return b ? { ...b, label: "Nearest bar (lonkero to go)", icon: "🍺" } : null;
          })()
        : giverT(c, "teemu", "🍋"),
    onTurnIn(r, c) {
      const h = c.s.carry?.hand;
      const sipped = !!h && h.sips < h.total;
      if (c.s.carry) c.s.carry.hand = null;
      return sipped
        ? '"Someone has been drinking this." Teemu looks at you. You look at the snow. He drinks it anyway.'
        : '"Still cold! You are family now." Teemu cracks it open with the sound of a man saved.';
    },
    done: "Lonkero delivered. The sauna can now legally be heated.",
  },
  {
    id: "avanto",
    giver: "teemu",
    title: "Sauna law §1: the avanto",
    pitch:
      '"Sauna without avanto is just a hot room. Go dip in the ice hole behind the public sauna. Or fall through a lake, I don\'t judge. Then come tell me."',
    steps: ["Take an ice-hole dip: the avanto behind the public sauna (or a lake…)", "Tell Teemu you survived (E)"],
    reward: { money: 20, fun: 20 },
    turnIn: 1,
    tick(r, c) {
      if (r.step === 0 && c.plunged) {
        r.step = 1;
        c.toast("Your soul left your body and came back with a complaint. Go tell Teemu!", "good");
      }
    },
    target: (r, c) =>
      r.step === 0 ? (c.places.sauna ? { ...c.places.sauna, label: "Public sauna (avanto out back)", icon: "🧊" } : null) : giverT(c, "teemu", "🧖"),
    onTurnIn: () => "\"You did it! Now you are 4% Finnish.\" Teemu writes it in a notebook titled 'Tourists who are 4% Finnish'.",
    done: "Avanto survived. Your blood is now 30% löyly.",
  },
  // ------------------------------------------------------------------ Pirjo, ski instructor
  {
    id: "black_run",
    giver: "instructor",
    title: "Black diamond, white knuckles",
    pitch:
      '"You ski like a fridge on ice. Prove me wrong: 400 metres on a black run, no crashing. The black ones are on the far side of the fell, check the map."',
    steps: ["Ski 400 m on a black piste without crashing"],
    reward: { money: 60, fun: 25 },
    tick(r, c) {
      const p = c.s.player;
      if (c.crashed && r.n > 20) {
        c.toast(`Crash at ${Math.round(r.n)} m! Pirjo felt that from the village. From zero again.`, "bad");
        r.n = 0;
      }
      if (p.mode === "ski" && !p.butt && p.pisteId && c.places.blackPistes.has(p.pisteId)) r.n += c.moved;
      if (r.n >= 400) return "done";
    },
    target: (r, c) => (c.places.blackTop && r.n === 0 ? { ...c.places.blackTop, label: "Top of the black run", icon: "⚫" } : null),
    progress: (r) => `${Math.floor(r.n)} / 400 m clean`,
    blocked: (c) => (c.s.stats.hasSkis ? null : '"Skis first. Ski Rental is right behind me. I\'ll wait."'),
    done: "Clean black run! Pirjo nods slowly. From her, that's a medal.",
  },
  {
    id: "backflip",
    giver: "instructor",
    title: "Send it",
    pitch: '"Today\'s lesson: the backflip. Jump, hold S in the air to rotate back, let go, land on your feet. Skis or no skis. Insurance is your problem."',
    steps: ["Land a clean backflip (jump, hold S in the air)"],
    reward: { money: 35, fun: 20 },
    tick(r, c) {
      if (c.landed === 1) return "done";
      if (c.landed === -1 && r.t <= 0) {
        r.t = 1;
        c.toast("That was a FRONT flip. Pirjo said BACK. Pirjo is disappointed but also impressed.", "info");
      }
    },
    done: "Backflip landed! Somewhere a physiotherapist just got a little richer.",
  },
  {
    id: "butt_slide",
    giver: "instructor",
    title: "Bum boarding 101",
    pitch: '"Before skis, the basics. Sit down on a slope and slide 200 metres on your butt. Q without skis. Every Finn learns this before walking."',
    steps: ["Butt-slide 200 m down any slope"],
    reward: { money: 20, fun: 15 },
    tick(r, c) {
      const p = c.s.player;
      if (p.mode === "ski" && p.butt) r.n += c.moved;
      if (r.n >= 200) return "done";
    },
    progress: (r) => `${Math.floor(r.n)} / 200 m`,
    done: "200 m on your butt! Your trousers have achieved a new level of wet.",
  },
  // ------------------------------------------------------------------ Sanna, hotel reception
  {
    id: "ski_pole",
    giver: "reception",
    title: "Lost property",
    pitch:
      '"A guest went up the mountain with ONE ski pole and left the other at my desk. She\'s waiting at the summit café. Take it up? The lifts are faster than walking. Trust me."',
    steps: ["Take the ski pole up to the summit café (ride a lift)"],
    reward: { money: 45, fun: 15 },
    tick(r, c) {
      const cafe = c.places.summitCafe;
      if (!cafe) return "done";
      if (inVenue(c.s, cafe.id) || (!c.s.interior && d2(c.s.player.x, c.s.player.z, cafe.x, cafe.z) < 12)) return "done";
    },
    target: (r, c) => (c.places.summitCafe ? { ...c.places.summitCafe, label: "Summit café (deliver the pole)", icon: "🎿" } : null),
    done: '"MY POLE!" She skis off at once with two poles and zero thanks. Sanna sends a tip anyway.',
  },
  {
    id: "selfie",
    giver: "reception",
    title: "Paparazzi",
    pitch:
      '"Some days a celebrity comes to town and the guests talk of nothing else. Get a selfie with them for the hotel wall. The map (M) shows what\'s on today."',
    steps: ["Get a selfie with the visiting celebrity (M · Today in Levi)"],
    reward: { money: 40, fun: 15 },
    tick(r, c) {
      if (c.selfie) return "done";
    },
    target: (r, c) => (c.celebPos ? { ...c.celebPos, label: "The celebrity", icon: "📸" } : null),
    progress: (r, c) => (c.celebPos ? "the celebrity is out right now!" : c.celebToday ? "a celebrity is in town today" : "no celebrity today: maybe tomorrow"),
    done: "Selfie secured. Sanna frames it next to a photo of a reindeer wearing sunglasses.",
  },
  // ------------------------------------------------------------------ Jonna, bartender
  {
    id: "happy_hour",
    giver: "bartender",
    title: "Happy hour survivor",
    pitch: '"Happy hour: 15 to 18. Five drinks inside it, and you stay vertical. No blackout. Regulars do it every day. Respect the craft."',
    steps: ["Have 5 drinks during happy hour (15:00–18:00) without blacking out"],
    reward: { money: 30, fun: 25 },
    tick(r, c) {
      const h = hourOfDay(c.s);
      if (c.blackout && r.n > 0) {
        r.n = 0;
        c.toast("Blackout! The happy hour counter resets. Jonna saw nothing. Jonna sees everything.", "bad");
      }
      if (h >= 15 && h < 18) {
        r.n += c.drinks;
        if (r.n >= 5) return "done";
      } else if (r.n > 0) {
        c.toast(`Happy hour is over at ${r.n}/5. Again tomorrow, champ.`, "bad");
        r.n = 0;
      }
    },
    target: (r, c) => giverT(c, "bartender", "🍻"),
    progress: (r, c) => {
      const h = hourOfDay(c.s);
      return h >= 15 && h < 18 ? `${r.n} / 5 drinks · ends 18:00` : h < 15 ? "starts at 15:00" : "over for today: tomorrow 15:00";
    },
    done: "Five happy-hour drinks and still standing. Jonna pours you a glass of water like a medal.",
  },
  {
    id: "contest",
    giver: "bartender",
    title: "Under the table",
    pitch:
      "\"See the locals at the bar? They think tourists can't drink. Pick 'Drinking contest' from any bar menu and win it. Make me proud. Or at least make me money.\"",
    steps: ["Win a drinking contest (bar menu)"],
    reward: { money: 30, fun: 20 },
    tick(r, c) {
      if (c.contestWon) return "done";
    },
    target: (r, c) => {
      const b = c.nearestBar();
      return b && c.s.player.mode !== "inside" ? { ...b, label: "Nearest bar", icon: "🥃" } : null;
    },
    done: "You drank a Finn under the table. Jonna adds your name to the chalkboard. Spelled wrong, but there.",
  },
  // ------------------------------------------------------------------ Jouni, reindeer herder
  {
    id: "reindeer",
    giver: "herder",
    title: "The great reindeer escape",
    pitch: '"Poro number 47. Rudolf-Pekka. He jumped the fence again. He likes tourists and hates me. Find him and bring him back. Don\'t run at him."',
    steps: ["Find Rudolf-Pekka, the escaped reindeer", "Catch him (he's skittish: keep trying)", "Lead him back to Jouni"],
    reward: { money: 50, fun: 20 },
    deer: true,
    start(r, c) {
      const g = c.giver("herder");
      const a = ((c.s.time * 7.13) % 1) * Math.PI * 2;
      let best = { x: g.x + 150, z: g.z };
      for (let i = 0; i < 12; i++) {
        const aa = a + i * 0.52;
        const x = g.x + Math.cos(aa) * 170,
          z = g.z + Math.sin(aa) * 170;
        if (!c.world.isOnRoad(x, z) && Math.abs(c.world.heightAt(x, z) - c.world.heightAt(g.x, g.z)) < 40) {
          best = { x, z };
          break;
        }
      }
      r.x = best.x;
      r.z = best.z;
    },
    tick(r, c) {
      const p = c.s.player;
      const d = d2(p.x, p.z, r.x, r.z);
      if (r.n > 0) {
        // bolting
        r.n -= c.dt;
        const v = 9 * c.dt;
        r.x += r.a * v; // QuestSystem keeps followers out of buildings
        r.z += r.b * v;
        return;
      }
      if (r.step === 0 && d < 35) {
        r.step = 1;
        c.toast("There he is! Rudolf-Pekka is licking road salt off a sign. Approach slowly…", "info");
      }
      if (r.step === 1 && d < 5 && !c.s.interior) {
        if (r.k < 2) {
          r.k++;
          r.n = 2.6;
          const l = d || 1;
          r.a = (r.x - p.x) / l;
          r.b = (r.z - p.z) / l;
          c.sayAt(r.x, r.z, r.k === 1 ? "PFFRT!" : "*indignant snort*", "Rudolf-Pekka");
          c.toast(r.k === 1 ? "He bolts! Reindeer: 1, you: 0." : "He bolts again, slower. He is getting bored of this game.", "info");
        } else {
          r.step = 2;
          c.toast("He sighs and lets you loop the rope over his antlers. He has accepted his fate. Lead him back to Jouni.", "good");
        }
      }
      if (r.step === 2) {
        c.follow(r, 6, ["*the reindeer sits down and refuses*", "*Rudolf-Pekka is eating a bush now*"]);
        const g = c.giver("herder");
        if (d2(r.x, r.z, g.x, g.z) < 12) return "done";
      }
    },
    target: (r, c) => (r.step < 2 ? { x: r.x, z: r.z, label: "Rudolf-Pekka (escaped reindeer)", icon: "🦌" } : giverT(c, "herder", "🦌")),
    done: 'Rudolf-Pekka is back. Jouni says "Mm." It\'s the warmest "Mm" you\'ve ever heard.',
  },
  // ------------------------------------------------------------------ Veikko, snow sculptor
  {
    id: "carrot",
    giver: "sculptor",
    title: "A nose for art",
    pitch:
      '"My snowman has no nose. Without a nose he is just three balls. Get me a carrot from the supermarket. Hurry, the art is melting. (It is −22. It is not melting.)"',
    steps: ["Buy a carrot at a supermarket or kiosk (it's on the menu)", "Bring it to Veikko (E)"], // (carrot)
    reward: { money: 20, fun: 15 },
    turnIn: 1,
    tick(r, c) {
      // (carrot) a real item now: bought from any shop / kiosk menu (sim/items.ts "carrot"), carried in your pocket
      if (r.step === 0 && (c.s.stats.carrots ?? 0) > 0) {
        r.step = 1;
        c.toast("🥕 Carrot acquired. Veikko's snowman will see again.", "good");
      } else if (r.step === 1 && (c.s.stats.carrots ?? 0) <= 0) r.step = 0;
    },
    target: (r, c) => (r.step === 0 ? (c.places.shop ? { ...c.places.shop, label: "Supermarket (carrot)", icon: "🥕" } : null) : giverT(c, "sculptor", "🥕")),
    onTurnIn: (r, c) => (
      (c.s.stats.carrots = Math.max(0, (c.s.stats.carrots ?? 0) - 1)), 'Veikko pushes the carrot in with the precision of a surgeon. "Now… he SEES."'
    ),
    done: "The snowman has a nose. Art history is made.",
  },

  // ================================================================== CO-OP (coop.ts runs these)
  {
    id: "group_photo",
    giver: "tourist",
    title: "Group photo at the summit",
    pitch:
      '"My wife wants a photo of me with FRIENDS at the top. I have no friends here. Can you bring two more people? All of us at the summit cairn, at the same time."',
    steps: ["All members at the summit at the same time"],
    reward: { money: 35, fun: 30 },
    coop: { min: 3 },
    done: "📸 SNAP! Everybody blinked. Günther says it's perfect.",
  },
  {
    id: "relay",
    giver: "instructor",
    title: "Baton relay",
    pitch:
      '"Team exercise! One baton. Everybody skis at least 100 metres carrying it, hand it on with E, and the last one brings it to me at the Front Slope base."',
    steps: ["Every member skis 100 m with the baton (E: hand it on)", "Bring the baton to Pirjo at the Front Slope base"],
    reward: { money: 40, fun: 30 },
    coop: { min: 2 },
    done: "🏁 The baton is home! Pirjo blows a whistle she has been saving for years.",
  },
  {
    id: "shared_round",
    giver: "bartender",
    title: "Shared round",
    pitch:
      '"Group discount, Finnish style: everybody in the same bar buys a drink within two minutes of each other. Synchronised drinking. It\'s basically a sport."',
    steps: ["Everyone buys a drink in the same bar within 2 minutes"],
    reward: { money: 25, fun: 30 },
    coop: { min: 2 },
    done: "🍻 KIPPIS in perfect sync! The bar gives your group a round of free salmiakki shots. Nobody asked.",
  },
  {
    id: "conga",
    giver: "sculptor",
    title: "Conga through the village",
    pitch:
      '"I am making living art. A conga line! Three people or more, walking close behind the leader, 150 metres through the village. Don\'t break the line."',
    steps: ["Walk in a tight line (≤ 8 m apart) behind the leader for 150 m"],
    reward: { money: 30, fun: 35 },
    coop: { min: 3 },
    done: "💃 Conga complete! A bus of tourists joins in at the end. Veikko is weeping with joy.",
  },
  {
    id: "carpool",
    giver: "teemu",
    title: "Car pool to the gig",
    pitch: '"Gig at the Areena tonight! Somebody drives, everybody else rides along, all in ONE car. Taxis are for people with money."',
    steps: ["One member drives, the others ride in that car, to the Areena"],
    reward: { money: 30, fun: 30 },
    coop: { min: 2, max: 4 }, // a car has 4 seats,
    done: "🚗 Everyone arrived in one car! Nobody threw up. Teemu calls it a miracle.",
  },
  {
    id: "butt_race",
    giver: "instructor",
    title: "Tandem butt-slide race",
    pitch: '"Race! On your butts. You only score metres while another racer is sliding near you. First to 150 metres wins. No skis, no shame."',
    steps: ["Butt-slide 150 m while another member slides near you (first wins)"],
    reward: { money: 25, fun: 30 },
    coop: { min: 2 },
    done: "🏆 Butt race over! Your trousers will never be dry again.",
  },

  // ================================================================== (content) more solo quests
  {
    id: "lost_boot",
    giver: "reception",
    title: "The one-booted man",
    pitch:
      "\"A guest left for the gondola wearing one ski boot and one hotel slipper. Very confident man. He's hopping around at the TOP station now. Take him his boot? Don't crash: boots fly.\"",
    steps: ["Bring the ski boot to the guest at the top of the Express gondola", "You crashed and the boot flew off! Pick it up"],
    reward: { money: 45, fun: 20 },
    start(r, c) {
      const t = c.places.gondolaTop;
      const g = c.free(t.x + 7, t.z + 5);
      r.a = g.x;
      r.b = g.z;
    },
    tick(r, c) {
      const p = c.s.player;
      if (r.step === 0 && c.crashed) {
        // the boot keeps your momentum and then some
        const sp = Math.hypot(p.vx, p.vz);
        const ux = sp > 0.5 ? p.vx / sp : Math.cos(rand(c.s) * 6.283),
          uz = sp > 0.5 ? p.vz / sp : Math.sin(rand(c.s) * 6.283);
        const far = 5 + Math.min(14, sp * 0.6) + rand(c.s) * 4;
        const b = c.free(p.x + ux * far, p.z + uz * far);
        r.x = b.x;
        r.z = b.z;
        r.step = 1;
        r.n++;
        c.toast(
          r.n === 1
            ? "The boot flies off on its own adventure. Go get it."
            : r.n < 4
              ? `Boot overboard, again (${r.n}×). It's starting to like this.`
              : "The boot has filed for independence. Fetch it.",
          "bad",
        );
      }
      if (r.step === 1 && !c.s.interior && d2(p.x, p.z, r.x, r.z) < 2.6) {
        r.step = 0;
        if (r.n === 1) c.sayAt(p.x, p.z, "*recovers boot, brushes snow off it, pretends nothing happened*");
      }
      if (r.step === 0 && !c.s.interior && (p.mode === "walk" || p.mode === "ski") && d2(p.x, p.z, r.a, r.b) < 4.5) {
        c.sayAt(
          r.a,
          r.b,
          r.n ? '"Why is it full of snow? …Never mind. I accept it."' : '"MY BOOT! I have been hopping for an hour. I have one very strong leg now."',
          "One-booted guest",
        );
        return "done";
      }
    },
    extras: (r) => [{ key: "boot-guest", x: r.a, z: r.b, outfit: "ski", role: "tourist", act: r.step === 0 ? "wave" : "idle" }],
    boot: (r) => (r.step === 1 ? { x: r.x, z: r.z } : null),
    target: (r, c) =>
      r.step === 1 ? { x: r.x, z: r.z, label: "Your flying ski boot", icon: "🥾" } : { x: r.a, z: r.b, label: "One-booted guest (gondola top)", icon: "🥾" },
    progress: (r, c) => (r.step === 1 ? "pick up the boot" : `${Math.round(d2(c.s.player.x, c.s.player.z, r.a, r.b))} m${r.n ? ` · dropped ${r.n}×` : ""}`),
    done: 'The guest now has two boots. He keeps the slipper on one of them anyway. "For luck." Sanna sends a tip.',
  },
  {
    id: "bar_crawl",
    giver: "bartender",
    title: "Après-ski pub crawl",
    pitch:
      '"Market research. Go to THREE different bars, have a drink in each, and tell me if anyone is pouring bigger than me. You\'ll be paid in money and regret."',
    steps: ["Have a drink in 3 different bars", "Report back to Jonna (E)"],
    reward: { money: 35, fun: 30 },
    turnIn: 1,
    blocked: (c) => (c.places.bars.length < 3 ? '"This village has fewer than three bars? Then where am I?"' : null),
    tick(r, c) {
      if (r.step !== 0 || c.drinks <= 0) return;
      const i = c.places.bars.findIndex((b) => inVenue(c.s, b.id));
      if (i < 0 || i > 30 || r.k & (1 << i)) return;
      r.k |= 1 << i;
      r.n++;
      if (r.n >= 3) {
        r.step = 1;
        c.toast("Three bars done. Research complete. Go tell Jonna, walking in a mostly straight line.", "good");
      } else c.toast(`Bar ${r.n}/3 logged. ${r.n === 1 ? "Purely scientific." : "Your notes now say 'gud bar'."}`, "info");
    },
    target: (r, c) => {
      if (r.step === 1) return giverT(c, "bartender", "📝");
      const p = c.s.player;
      let best: Target | null = null,
        bd = 1e9;
      c.places.bars.forEach((b, i) => {
        if (r.k & (1 << i)) return;
        const d = d2(p.x, p.z, b.x, b.z);
        if (d < bd) {
          bd = d;
          best = { x: b.x, z: b.z, label: "A bar you haven't 'researched' yet", icon: "🍻" };
        }
      });
      return best;
    },
    progress: (r) => `${r.n} / 3 bars`,
    onTurnIn: (r, c) =>
      c.s.stats.intox > 55
        ? "You give your report. It is mostly hand gestures and the word 'lonkero'. Jonna nods. \"Same as last year's.\""
        : "\"Smaller pours everywhere? I KNEW it.\" Jonna writes '+1' on the wall behind the till.",
    done: "Pub crawl complete. Your liver has requested a transfer to a different body.",
  },
  {
    id: "style_points",
    giver: "instructor",
    title: "Style points",
    pitch:
      "\"The judges at the Fun Park want a chain. Land tricks one after another, no crash, a few seconds apart: the multiplier grows. 300 points in one combo. Then I'll stop calling you 'the fridge'.\"",
    steps: ["Score a 300-point trick combo (land flips/spins back to back, no crash)"],
    reward: { money: 50, fun: 30 },
    start(r, c) {
      r.n = 0;
    },
    tick(r, c) {
      const chain = liveChain(c.s);
      if (chain > r.n) r.n = chain;
      if (chain >= 300) return "done";
      if (c.crashed && r.t <= 0 && styleOf(c.s).combo > 1) {
        r.t = 20;
        c.sayAt(c.s.player.x, c.s.player.z, "Combo broken. The judges look away politely.");
      }
    },
    target: (r, c) => (c.places.funPark && r.n === 0 ? { ...c.places.funPark, label: "Fun Park (jumps)", icon: "🛹" } : null),
    progress: (r, c) => `combo now ${liveChain(c.s)} · best ${r.n} / 300`,
    done: "300-point combo! Pirjo holds up a scorecard. It says '7'. Then she flips it: it was a '10' upside down. Probably.",
  },
  {
    id: "aurora_photo",
    giver: "tourist",
    title: "Aurora or it didn't happen",
    pitch:
      '"I paid for the Northern Lights Guarantee™ package. The guarantee is: no refunds. Please, get me ONE photo. Away from the village lights, and stand still: long exposure. And do NOT whistle at them."',
    steps: ["When the northern lights are out: go 250 m+ from the village lights and stand still for 6 s"],
    reward: { money: 40, fun: 25 },
    tick(r, c) {
      const p = c.s.player;
      const out = !c.s.interior && (p.mode === "walk" || p.mode === "ski");
      const dark = d2(p.x, p.z, c.places.village.x, c.places.village.z) > 250;
      if (!out || !dark || c.aurora < 0.25) {
        r.n = 0;
        return;
      }
      if (c.moved > 0.03 * Math.max(1, c.dt * 60)) {
        if (r.n > 2 && r.t <= 0) {
          r.t = 6;
          c.toast("Blurry. The aurora is now a green smear and you are a ghost. Hold still.", "info");
        }
        r.n = 0;
        return;
      }
      r.n += c.dt;
      if (r.n >= 6) return "done";
    },
    target: (r, c) => {
      if (c.aurora < 0.25) return null;
      const p = c.s.player,
        v = c.places.village;
      const d = d2(p.x, p.z, v.x, v.z);
      if (d > 250) return null;
      const l = d || 1;
      return { x: v.x + ((p.x - v.x) / l) * 270, z: v.z + ((p.z - v.z) / l) * 270, label: "Away from the village lights", icon: "🌌" };
    },
    progress: (r, c) =>
      c.aurora < 0.25
        ? "sky is quiet: wait for night and the revontulet (check the sky)"
        : d2(c.s.player.x, c.s.player.z, c.places.village.x, c.places.village.z) <= 250
          ? "aurora is up! get away from the village lights"
          : r.n > 0
            ? `exposing… ${r.n.toFixed(1)} / 6 s`
            : "aurora is up! stand still",
    done: 'Click. A green sky, a black fell and a thumb. Günther cries. "It is the most beautiful thumb I have ever seen."',
  },
  {
    id: "safari",
    giver: "guide",
    title: "Snowmobile safari: some assembly required",
    pitch:
      '"Small problem. I went over a bump and when I looked back the sleigh was empty. Three tourists, somewhere out there in the forest. Find them, point them back to my tracks. Take a snowmobile if you find one. Do not tell the agency."',
    steps: ["Find the 3 tourists who fell off the safari sleigh", "Tell Raimo everyone is (mostly) fine (E)"],
    reward: { money: 60, fun: 30 },
    turnIn: 1,
    start(r, c) {
      r.a = rand(c.s) * Math.PI * 2;
      r.b = rand(c.s);
    },
    tick(r, c) {
      if (r.step !== 0) return;
      const p = c.s.player;
      for (let i = 0; i < 3; i++) {
        if (r.k & (1 << i)) continue;
        const t = safariSpot(r, c, i);
        if (d2(p.x, p.z, t.x, t.z) > 6 || c.s.interior) continue;
        r.k |= 1 << i;
        r.n++;
        const sled = isOn(c.s, "snowmobile");
        c.sayAt(t.x, t.z, SAFARI_LINES[i] + (sled ? " Nice snowmobile. Is it the one that dropped us?" : ""), "Safari tourist");
        if (r.n >= 3) {
          r.step = 1;
          c.toast("All three found and pointed home. Now go tell Raimo before the agency calls.", "good");
        }
      }
    },
    extras: (r, c) => {
      const out: QuestExtra[] = [];
      if (r.step === 0)
        for (let i = 0; i < 3; i++)
          if (!(r.k & (1 << i))) {
            const t = safariSpot(r, c, i);
            out.push({ key: `safari-${i}`, x: t.x, z: t.z, outfit: "ski", role: "tourist", act: i === 0 ? "wave" : i === 1 ? "lie" : "phone" });
          }
      return out;
    },
    target: (r, c) => {
      if (r.step === 1) return giverT(c, "guide", "🛷");
      const p = c.s.player;
      let best: Target | null = null,
        bd = 1e9;
      for (let i = 0; i < 3; i++) {
        if (r.k & (1 << i)) continue;
        const t = safariSpot(r, c, i);
        const d = d2(p.x, p.z, t.x, t.z);
        if (d < bd) {
          bd = d;
          best = { ...t, label: "Lost safari tourist", icon: "🆘" };
        }
      }
      return best;
    },
    progress: (r) => `${r.n} / 3 tourists found`,
    onTurnIn: (r, c) => "\"All three? Good. Same number as I started with.\" Raimo crosses out 'lost' and writes 'free-range experience'.",
    done: "Safari complete. The brochure now says 'interactive'.",
  },
];

/** (content) where safari tourist i is sitting in the snow: deterministic from the run's seed. */
function safariSpot(r: QuestRun, c: QCtx, i: number): Pt2 {
  const g = c.giver("guide");
  const gy = c.world.heightAt(g.x, g.z);
  let fb: Pt2 | null = null;
  for (let k = 0; k < 10; k++) {
    const a = r.a + i * 2.09 + k * 0.37;
    const rad = 120 + 110 * ((r.b * 7.31 + i * 0.618 + k * 0.17) % 1);
    const x = g.x + Math.cos(a) * rad,
      z = g.z + Math.sin(a) * rad;
    fb ??= { x, z };
    if (!c.world.isOnRoad(x, z) && Math.abs(c.world.heightAt(x, z) - gy) < 45) return c.free(x, z);
  }
  return c.free(fb!.x, fb!.z);
}
const SAFARI_LINES = [
  '"Finally! I have been waving at trees for an hour. They don\'t wave back."',
  "\"I'm fine! I'm just lying here. Becoming one with the snow. Is my leg still attached? Good.\"",
  '"I have zero bars of signal and one bar of chocolate. I am NOT sharing."',
];
function isOn(s: SimState, kind: string): boolean {
  const d = s.drive;
  if (!d || d.current < 0 || s.player.mode !== "drive") return false;
  return d.vehicles.find((v) => v.id === d.current)?.kind === kind;
}

export const QUEST_BY_ID = new Map(QUESTS.map((q) => [q.id, q]));
