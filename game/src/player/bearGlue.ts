/**
 * (bear) Game-side glue for the brown-bear encounters (src/npc/bear.ts): tells the bears how the player
 * is moving (on foot / skis / in which vehicle), whether they're playing dead, hears the horn and loud
 * emotes, and turns the story beats into one short toast each. Debug: window.__levi.bear.spawnNear().
 */
import type { NpcSystem } from "../npc";
import type { Bear, BearEvent, BearSense } from "../npc/bear";
import type { SimState, ToastKind } from "../sim/types";
import type { DriveSystem } from "../drive";

/** emotes loud enough to count as shouting at a bear (Moi!, Humppa, Jee!, Kippis!) */
const LOUD_EMOTES = new Set([1, 3, 4, 7]);
/** The Worm: lying flat on the snow, i.e. playing dead */
const WORM = 8;

const LINES: Partial<Record<BearEvent, [string, ToastKind]>> = {
  notice: ["A brown bear. Awake. In December. It is as unhappy about this as you are. Don't run.", "bad"],
  chase: ["You ran. The bear takes that as an invitation.", "bad"],
  calmLeave: ["The bear decides you're not worth staying awake for and ambles off.", "good"],
  deadLeave: ["The bear sniffs you, concludes you're mostly lonkero, and wanders off.", "good"],
  scared: ["The bear does not like the noise. It leaves, briskly.", "good"],
  hurt: ["The bear has had enough of this and leaves. Honestly, same.", "good"],
  carHit: ["You hit a bear. It gets up, looks at your bonnet, and leaves. The bonnet stays.", "bad"],
};

export class BearGlue {
  private lastEmote = 0;
  private said = new Map<Bear, Set<BearEvent>>();
  private toastT = 0;

  constructor(
    private o: {
      npcs: NpcSystem;
      drive: DriveSystem;
      getState: () => SimState;
      /** current emote id (src/player/wheels.ts) */
      emote: () => number;
      /** the local player is knocked down (src/player/brawl.ts) */
      down: () => boolean;
      toast: (text: string, kind: ToastKind) => void;
    },
  ) {
    const bears = o.npcs.bears;
    bears.sense = () => this.sense();
    bears.onEvent = (e, b) => this.event(e, b);
    o.drive.honkListeners.push((v) => bears.noise(v.x, v.z, v.kind === "kicksled" ? 25 : 90));
  }

  private sense(): BearSense {
    const s = this.o.getState();
    const p = s.player;
    const v = this.o.drive.driving(s);
    const em = this.o.emote();
    if (em !== this.lastEmote) {
      if (LOUD_EMOTES.has(em) && p.mode !== "inside") this.o.npcs.bears.noise(p.x, p.z, 55);
      this.lastEmote = em;
    }
    const now = performance.now() / 1000;
    if (now - this.toastT > 600) this.said.clear();
    return {
      vx: v ? v.vx : Number.isFinite(p.vx) ? p.vx : 0,
      vz: v ? v.vz : Number.isFinite(p.vz) ? p.vz : 0,
      vehicle: v ? { kind: v.kind, speed: v.speed } : null,
      playingDead: em === WORM,
      down: this.o.down(),
    };
  }

  /** One short line per beat, once per bear, never two within a few seconds. */
  private event(e: BearEvent, b: Bear): void {
    const line = LINES[e];
    if (!line) return;
    let set = this.said.get(b);
    if (!set) this.said.set(b, (set = new Set()));
    if (e === "notice" && set.has("notice")) return;
    if (set.has(e) && e !== "carHit") return;
    // the leaving lines end the encounter: forget it so the next bear (same slot) talks again
    const ends = e === "calmLeave" || e === "deadLeave" || e === "scared" || e === "hurt";
    const now = performance.now() / 1000;
    if (now - this.toastT < 3 && !ends) return;
    set.add(e);
    this.toastT = now;
    this.o.toast(line[0], line[1]);
    if (ends) this.said.delete(b);
  }

  // ---------------------------------------------------------------- debug (window.__levi.bear)

  /** A bear `dist` m in front of you, facing you. */
  spawnNear(dist = 30): Bear | null {
    return this.o.npcs.spawnBear(dist);
  }
  get bears(): readonly Bear[] {
    return this.o.npcs.bears.list.filter((b) => b.active);
  }
  get stats() {
    return this.o.npcs.bears.stats;
  }
  /** fast-forward the random-encounter clock */
  soon(): void {
    const b = this.o.npcs.bears;
    b.wildT = b.nextT;
  }
}
