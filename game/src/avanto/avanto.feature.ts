/**
 * The avanto dare at the public sauna (rules in dare.ts): E at the ice hole starts it, the breath cue and the cold
 * clock show on the prompt line, Space breathes out, E climbs out. The cold shows as a shiver of the camera and, near
 * the end, a blur added through the screen effects so it stacks with a drunk blur. Outlasting the three sauna-goers
 * sends the "avantoWin" act. Needs the interiors, which hold the plunge pose in the water while the dare runs.
 */
import { audio } from "../audio";
import { defineFeature } from "../features/context";
import { screenExtra } from "../player/effects";
import { TOUCH } from "../ui/device";
import { prefs } from "../ui/prefs";
import { typesIntoField } from "../ui/typing";
import { breathe, cueStep, darePrompt, rivalsIn, shiver, STRAY, startDare, stepDare, wins, type Dare } from "./dare";

/** camera shiver at full cold (radians of roll / pitch) and its speed (Hz-ish) */
const SHIVER_ROT = 0.022;
const SHIVER_RATE = 31;
/** blur at full cold (CSS px); the screen stays sharp until the shiver is past BLUR_FROM */
const BLUR_MAX = 2.4;
const BLUR_FROM = 0.55;
const BLUR_STEPS = 6;
/** a panicked gasp or a missed breath jolts the shiver for this long (seconds) */
const JOLT = 0.45;

export default defineFeature("avanto", {
  after: ["interiors"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    let dare: Dare | null = null;
    let text = "";
    let shownSec = -1;
    let shownLeft = -1;
    let shownCue = -1;
    let shownBlur = 0;
    let jolt = 0;
    let misses = 0;
    let beat = 0;

    const setBlur = (step: number): void => {
      if (step === shownBlur) return;
      shownBlur = step;
      screenExtra.blur = (step / BLUR_STEPS) * BLUR_MAX;
      screenExtra.drain = step * 0.06;
    };

    const end = (quiet: boolean): void => {
      if (!dare) return;
      const d = dare;
      dare = null;
      interiors.plungeHold = false;
      setBlur(0);
      if (quiet) return;
      // losing is silent: the prompt line just goes away; only a win speaks (the sim's line)
      if (wins(d, d.t)) ctx.push({ type: "act", action: "avantoWin" });
    };

    const onKey = (e: KeyboardEvent): void => {
      if (!dare || e.code !== "Space" || e.repeat || typesIntoField(e) || ctx.ui.overlayOpen()) return;
      const r = breathe(dare);
      if (r === "good") audio.play("breath", null, { variant: 1, gain: 0.9 });
      else {
        jolt = JOLT;
        audio.play("breath", null, { variant: 0, gain: 1, pitch: 1.35 });
      }
    };
    window.addEventListener("keydown", onKey);

    interiors.dareHook = {
      label: (p) => (p.kind === "avanto" ? (dare ? "Climb out of the ice hole" : "Take the dare: stay in the ice hole") : null),
      use: (p) => {
        if (p.kind !== "avanto" || !dare) return false;
        end(false);
        return true;
      },
      begin: (s) => {
        dare = startDare(s.rng, s.interior?.x ?? 0, s.interior?.z ?? 0);
        interiors.plungeHold = true;
        shownSec = shownCue = -1;
        misses = 0;
        beat = dare.beat;
        jolt = 0;
      },
    };
    ctx.onPromptOverride((s) => {
      if (!dare || !s.interior) return null;
      const sec = Math.floor(dare.t);
      const n = rivalsIn(dare);
      const cue = cueStep(dare);
      if (sec !== shownSec || n !== shownLeft || cue !== shownCue) {
        shownSec = sec;
        shownLeft = n;
        shownCue = cue;
        text = darePrompt(dare, cue, TOUCH);
      }
      return text;
    });
    ctx.onFrame("player", (f) => {
      if (!dare) return;
      const s = f.state;
      if (!s.interior || s.player.mode !== "inside") return end(true);
      if (f.paused) return;
      const out = stepDare(dare, f.dt);
      if (dare.misses !== misses) {
        misses = dare.misses;
        jolt = JOLT;
      }
      // a new breath cycle starts: the breath in is the cue to get ready
      if (dare.beat !== beat) {
        beat = dare.beat;
        audio.play("breath", null, { variant: 0, gain: 0.55 });
      }
      if (out || Math.hypot(s.interior.x - dare.x, s.interior.z - dare.z) > STRAY) end(false);
    });
    // after the camera is placed for the frame, so the rig overwrites the shiver again next frame
    ctx.onFrame("late", (f) => {
      if (!dare) return;
      if (jolt > 0) jolt -= f.dt;
      const k = Math.min(1, shiver(dare) + (jolt > 0 ? (jolt / JOLT) * 0.5 : 0));
      setBlur(Math.round(Math.max(0, (k - BLUR_FROM) / (1 - BLUR_FROM)) * BLUR_STEPS));
      if (!prefs.shake || k <= 0) return;
      const t = f.clock * SHIVER_RATE;
      const a = k * SHIVER_ROT;
      ctx.camera.rotation.z += Math.sin(t) * a;
      ctx.camera.rotation.x += Math.sin(t * 1.37 + 1.1) * a * 0.6;
    });
    ctx.debug("avanto", {
      get dare() {
        return dare;
      },
    });
    ctx.onDispose(() => {
      window.removeEventListener("keydown", onKey);
      setBlur(0);
      interiors.dareHook = null;
      interiors.plungeHold = false;
    });
  },
});
