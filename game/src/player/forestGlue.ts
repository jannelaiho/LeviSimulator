/**
 * (forest) Game-side glue for the forest life (src/npc/forestLife.ts): tells the animals how the player moves,
 * hears the horn and loud emotes, turns the story beats into one short toast each, hands out the makkara and the
 * lost-tourist reward, leaves paw prints via src/fx/tracks.ts, lets moose react to a passing wolverine, and spots
 * animals in a Frostagram selfie. Debug: window.__levi.forest (spawnNear, scene, stats, …).
 */
import type { NpcSystem } from "../npc";
import type { AnimalKind, ForestEvent, SceneKind } from "../npc/forestLife";
import { ANIMAL_KINDS, SCENE_KINDS } from "../npc/forestLife";
import type { SimState, ToastKind } from "../sim/types";
import type { DriveSystem } from "../drive";

/** emotes loud enough to scare wildlife (Moi!, Humppa, Jee!, Kippis!), as for the bear */
const LOUD_EMOTES = new Set([1, 3, 4, 7]);

const LINES: Partial<Record<ForestEvent, [string, ToastKind]>> = {
  huntersNear: ["Hunters nearby: orange vests and a barking spitz. Wear something orange in the woods. Or sing.", "info"],
  makkara: ["Makkara from the laavu fire. Charred outside, lava inside. Perfect. (+warmth)", "good"],
  jayTheft: ["A kuukkeli swoops in and steals your makkara. It is not even slightly sorry.", "info"],
  lostAsk: ["A lost tourist is waving at you from the trees. Talk to them (E) and lead them back to the village.", "info"],
  lostFollow: ["The lost tourist follows you. Lead them back to the village lights. Don't go too fast.", "info"],
  lostWait: ["You left your tourist behind. They are now shouting at a spruce.", "bad"],
  lostHome: ["You brought the lost tourist back to civilisation. They tip you €25 and promise to buy a map. (+fun)", "good"],
  wolverine: ["An ahma! A wolverine lopes past. Most Finns never see one. Nobody will believe you.", "good"],
  pounce: ["A fox listening for voles under the snow… and dives in head first. Mousing. Ten out of ten.", "good"],
  owl: ["Something is watching you from the top of a spruce. An owl. It is not impressed.", "info"],
  chase: ["A fox is after a hare! The hare zig-zags like it's been doing this all its life. It has.", "info"],
  ptarmigan: ["Riekko! A flock of ptarmigan bursts out of the snow right next to you. Heart rate: also up.", "info"],
  herder: ["A reindeer herder on a snowmobile, moving his herd. Give them room: they're working.", "info"],
  photographers: ["Aurora photographers with tripods, staring at the cloud. Keep your head torch off.", "info"],
  dogVisit: ["The hunters' spitz runs up, barks at you twice and goes back to work. You've been inspected.", "info"],
};
/** shown once per session per event (the rest once per encounter, rate-limited) */
const ONCE = new Set<ForestEvent>(["pounce", "owl", "chase", "ptarmigan", "huntersNear", "herder", "photographers", "dogVisit", "wolverine"]);

const SELFIE: Record<string, string> = {
  hare: "Frostagram: you and a mountain hare. It looks better in white than you do.",
  fox: "Frostagram: a fox photobombs your selfie. It gets more likes than you.",
  ptarmigan: "Frostagram: ptarmigan in frame. Or snow with eyes. Hard to tell.",
  jay: "Frostagram: a kuukkeli selfie. It is checking your pockets for makkara.",
  squirrel: "Frostagram: a squirrel, mid-rant. Caption: 'locals are friendly'.",
  owl: "Frostagram: an owl glares into your lens. 3 likes, 2 of them from owls.",
  wolverine: "Frostagram: a WOLVERINE in your selfie. Blurry, obviously. Bigfoot energy.",
  raven: "Frostagram: a raven in shot. It has already judged your filter.",
  capercaillie: "Frostagram: a capercaillie! Finnish hunters will be jealous for weeks.",
  dog: "Frostagram: you and a hunting spitz. Best friends for eleven seconds.",
  reindeer: "Frostagram: you and the herd. The herder is not in the mood for a group photo.",
};

export class ForestGlue {
  private lastEmote = 0;
  private toastT = -99;
  private seen = new Set<ForestEvent>();
  private lastShot: string | null = null;
  private readonly sensed = { vx: 0, vz: 0, vehicle: false, sprint: false };

  constructor(private o: {
    npcs: NpcSystem;
    drive: DriveSystem;
    getState: () => SimState;
    emote: () => number;
    toast: (text: string, kind: ToastKind) => void;
    /** paw / hoof prints (src/fx/tracks.ts), optional */
    print?: (x: number, z: number, fx: number, fz: number, size: number) => void;
    /** Frostagram's last snapshot (src/player/phone.ts lastShot) */
    lastShot?: () => string | null;
  }) {
    const f = o.npcs.forest;
    f.sense = () => this.sense();
    f.onEvent = (e) => this.event(e);
    if (o.print) f.onPrint = o.print;
    f.onWolverine = (x, z) => o.npcs.moose.noise(x, z, 35);
    // chain the horn (bear / moose glue set it first)
    const prev = o.drive.onHonk;
    o.drive.onHonk = (v) => {
      prev?.(v);
      f.noise(v.x, v.z, v.kind === "kicksled" ? 25 : 80);
    };
  }

  private sense() {
    const s = this.o.getState();
    const p = s.player;
    const v = this.o.drive.driving(s);
    const em = this.o.emote();
    if (em !== this.lastEmote) {
      if (LOUD_EMOTES.has(em) && p.mode !== "inside") this.o.npcs.forest.noise(p.x, p.z, 40);
      this.lastEmote = em;
    }
    const o = this.sensed;
    o.vx = v ? v.vx : Number.isFinite(p.vx) ? p.vx : 0;
    o.vz = v ? v.vz : Number.isFinite(p.vz) ? p.vz : 0;
    o.vehicle = !!v;
    o.sprint = !v && p.mode === "walk" && Math.hypot(o.vx, o.vz) > 4.2;
    // Frostagram: an animal in the shot?
    const shot = this.o.lastShot?.() ?? null;
    if (shot && shot !== this.lastShot) {
      const k = this.o.npcs.forest.animalInFrame(30);
      if (k && SELFIE[k]) this.o.toast(SELFIE[k], "good");
    }
    this.lastShot = shot;
    return o;
  }

  private event(e: ForestEvent): void {
    const s = this.o.getState();
    const st = s.stats;
    if (e === "makkara") {
      st.warmth = Math.min(100, st.warmth + 25);
      st.fun += 5;
    } else if (e === "lostHome") {
      st.money += 25;
      st.fun += 15;
    }
    const line = LINES[e];
    if (!line) return;
    if (ONCE.has(e)) {
      if (this.seen.has(e)) return;
    }
    const now = performance.now() / 1000;
    const important = e === "makkara" || e === "lostHome" || e === "lostFollow" || e === "jayTheft";
    if (!important && now - this.toastT < 6) return;
    if (ONCE.has(e)) this.seen.add(e);
    this.toastT = now;
    this.o.toast(line[0], line[1]);
  }

  // ---------------------------------------------------------------- debug (window.__levi.forest)

  /** A small animal (or a flock) right in front of you. */
  spawnNear(kind: AnimalKind = "hare", dist = 0): string {
    if (!ANIMAL_KINDS.includes(kind)) return "kinds: " + ANIMAL_KINDS.join(", ");
    return this.o.npcs.forestSpawn(kind, dist) ? kind : "no room";
  }
  /** A scene right in front of you. */
  scene(kind: SceneKind = "chase"): string {
    if (!SCENE_KINDS.includes(kind)) return "scenes: " + SCENE_KINDS.join(", ");
    return this.o.npcs.forestScene(kind) ? kind : "failed (no spot / budget)";
  }
  get stats() {
    const f = this.o.npcs.forest;
    return { ...f.stats, counts: f.counts, nextAnimal: +(f.nextAnimal - f.animalT).toFixed(1), nextScene: +(f.nextScene - f.sceneT).toFixed(1) };
  }
  get list() {
    return this.o.npcs.forest.list;
  }
  get focus() {
    return this.o.npcs.forest.sceneFocus;
  }
  get sites() {
    return this.o.npcs.forest.siteList;
  }
  /** hide everything and stop spawning (screenshots) */
  pause(on = true): void {
    this.o.npcs.forest.paused = on;
    if (on) this.o.npcs.forest.clear();
  }
  clear(): void {
    this.o.npcs.forest.clear();
  }
  /** debug: most open view direction from (x, z) */
  openYaw(x: number, z: number): number {
    return this.o.npcs.forest.openYaw(x, z);
  }
  /** fast-forward the spawn clocks */
  soon(): void {
    const f = this.o.npcs.forest;
    f.animalT = f.nextAnimal;
    f.sceneT = f.nextScene;
  }
}
