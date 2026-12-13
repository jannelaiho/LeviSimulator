/**
 * Cutscene glue for Local Legend: talking to a giver plays their first-meeting scene once, and the first talk after
 * their arc is done plays the finale; the giver's wheel opens when the scene ends or is skipped. A scene starts only
 * in a safe spot (on foot beside the giver, outdoors, not fighting or falling) and stops at once if the player is hit,
 * falls, goes inside or gets into a vehicle. Scenes the character has seen can be replayed from the Locals list.
 * Debug: window.__levi.cutscene.
 */
import { defineFeature } from "../features/context";
import { ARC_STEPS, LOCALS } from "../legend/arcs";
import { arcsDoneOf, legendOf, stepOf } from "../legend/state";
import { addSettingToggle } from "../ui/audioSettings";
import { prefs, setPrefs } from "../ui/prefs";
import { GIVERS, type GiverId } from "../quests/defs";
import type { SimState } from "../sim";
import { CutscenePlayer } from "./player";
import { PROMOTION, SCENE_BY_ID, SCENES } from "./scenes";
import { LISTEN_BITS } from "./listen";
import { frameOf, type Scene } from "./script";

/** metres from the giver within which a scene may start; its shots stay close, inside the loaded world */
const NEAR = 6;
/** metres per second of drift that still counts as standing */
const STILL = 1.5;
/** seconds since the last blow before a scene may start */
const CALM_S = 4;
/** seconds the prompt line explains why a replay did not start */
const NOTE_S = 3;

const sceneFor = (giver: GiverId, kind: Scene["kind"]): Scene | undefined => SCENES.find((s) => s.giver === giver && s.kind === kind);

/** The scene this talk should open with, if the character has not seen it yet. */
function due(s: SimState, giver: GiverId): Scene | null {
  const seen = legendOf(s).seen ?? [];
  const finale = sceneFor(giver, "finale");
  if (finale && stepOf(s, giver) >= ARC_STEPS) {
    if (!seen.includes(finale.id)) return finale;
    // every arc done: the promotion plays here, at whoever the player is talking to
    return arcsDoneOf(s) >= LOCALS.length && !seen.includes(PROMOTION.id) ? { ...PROMOTION, giver } : null;
  }
  const meet = sceneFor(giver, "meet");
  return meet && !seen.includes(meet.id) ? meet : null;
}

function markSeen(s: SimState, sc: Scene): void {
  const l = legendOf(s);
  const seen = (l.seen ??= []);
  if (!seen.includes(sc.id)) seen.push(sc.id);
  // the finale stands in for a first meeting the player never had
  const meet = sceneFor(sc.giver, "meet");
  if (sc.kind === "finale" && meet && !seen.includes(meet.id)) seen.push(meet.id);
}

export default defineFeature("cutscene", {
  after: ["legend", "quests", "brawl", "phone", "net", "wheels"],
  mount(ctx) {
    const quests = ctx.get("quests");
    const brawl = ctx.get("brawl");
    const phone = ctx.get("phone");
    const player = new CutscenePlayer({ app: ctx.app, camera: ctx.camera, world: ctx.world, quests, rig: ctx.rig });
    let fightAt = 0;
    let hitSeq = 0;
    let note = "";
    let noteT = 0;

    const now = () => performance.now() / 1000;
    const hurt = (s: SimState): boolean => {
      const p = s.player;
      return !!(p.fall || p.trip || p.liftDrop || s.blackout || brawl.down);
    };
    const safe = (s: SimState): boolean => {
      const p = s.player;
      if (p.mode !== "walk" || s.interior || hurt(s) || p.clm || p.perch || Math.hypot(p.vx, p.vz) >= STILL) return false;
      // not while aiming: the aim zoom eases out during the scene and the saved field of view would bring it back
      return now() - brawl.fightAt > CALM_S && ctx.rig.aim <= 0.001;
    };
    /** any blow taken counts, not only a fist fight: snowballs, shots and shoves raise the hit counter too */
    const hits = (s: SimState): number => s.brawl?.hitSeq ?? 0;

    /** Starts a scene by its giver; `force` (tests) skips the safe-spot rules. */
    const start = (s: SimState, sc: Scene, force: boolean, after?: () => void): boolean => {
      const at = quests.giverAt(sc.giver);
      if (!at || player.playing) return false;
      const p = s.player;
      if (!force && (!safe(s) || Math.hypot(p.x - at.x, p.z - at.z) > NEAR)) return false;
      markSeen(s, sc);
      fightAt = brawl.fightAt;
      hitSeq = hits(s);
      player.play(sc, frameOf(at.x, at.z, p.x, p.z, p.yaw + Math.PI), (how) => {
        if (how !== "abort") after?.();
      });
      return true;
    };

    const story = quests.story;
    const storyDone = story?.done;
    if (story) {
      story.greet = (s, giver, open) => {
        // Off skips the scene without marking it seen, so switching it back on plays it at the next talk.
        if (!prefs.cutscenes) return false;
        const sc = due(s, giver);
        // a finale that completes the set leads straight into the promotion
        return (
          !!sc &&
          start(s, sc, false, () => {
            const next = due(s, giver);
            if (!next || !start(s, next, false, open)) open();
          })
        );
      };
      // A finished arc's toast says the giver wants a word, which is where the finale plays.
      const done = story.done;
      story.done = (s, def) => {
        const words = done(s, def);
        const finale = sceneFor(def.giver, "finale");
        return words && finale && prefs.cutscenes && due(s, def.giver) === finale ? `${words} ${GIVERS[def.giver].name} wants a word.` : words;
      };
    }

    addSettingToggle(
      "Story cutscenes",
      () => prefs.cutscenes,
      (on) => setPrefs({ cutscenes: on }),
    );

    // The player stands still while a scene runs, whatever keys were already held.
    ctx.onTick("beforeStep", (t) => {
      if (!player.playing) return;
      const i = t.input;
      i.forward = 0;
      i.right = 0;
      i.run = false;
      i.jump = false;
      i.jumpHeld = false;
      i.jumpCharge = false;
      i.jumpRelease = false;
      i.aim = false;
    });

    // the camera moves before the world reads it (sky dome, culling and chunk builds follow the camera)
    ctx.onFrame("camera", (f) => {
      if (noteT > 0) noteT -= f.dt;
      const s = f.state;
      if (player.playing && (s.player.mode !== "walk" || s.interior || hurt(s) || brawl.fightAt !== fightAt || hits(s) !== hitSeq)) player.stop("abort");
      player.frame(f.paused ? 0 : f.dt);
    });

    // others see a listener, not a frozen player (listen.ts); chained after the emote wheel and the minigames
    const net = ctx.get("net");
    if (net) {
      const prevBits = net.emoteBits;
      net.emoteBits = () => (player.playing ? LISTEN_BITS : (prevBits?.() ?? 0));
    }

    ctx.onPromptOverride(() => (player.playing ? "" : noteT > 0 ? note : null));

    // Replay buttons on the Locals list in the Quests app.
    const onReplay = (e: MouseEvent) => {
      const b = (e.target as Element | null)?.closest?.<HTMLElement>("[data-replay]");
      const sc = b && SCENE_BY_ID.get(b.dataset.replay ?? "");
      if (!sc) return;
      phone.close();
      if (start(ctx.state(), sc, false)) return;
      note = `Stand next to ${GIVERS[sc.giver].name}, on foot, to see that again.`;
      noteT = NOTE_S;
    };
    document.addEventListener("click", onReplay);

    ctx.debug("cutscene", {
      ids: SCENES.map((s) => s.id),
      /** plays a scene by id beside its giver, ignoring the safe-spot rules; false if it cannot */
      play: (id: string) => {
        const sc = SCENE_BY_ID.get(id);
        return !!sc && start(ctx.state(), sc, true);
      },
      skip: () => player.stop("skip"),
      /** the settings switch, for tests */
      setEnabled: (on: boolean) => setPrefs({ cutscenes: on }),
      playing: () => player.playing?.id ?? null,
      time: () => player.time,
      due: (giver: GiverId) => due(ctx.state(), giver)?.id ?? null,
    });
    ctx.onDispose(() => {
      document.removeEventListener("click", onReplay);
      player.dispose();
      if (story && storyDone) {
        story.greet = undefined;
        story.done = storyDone;
      }
    });
  },
});
