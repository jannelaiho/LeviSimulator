/**
 * The avanto dare at the public sauna (rules in dare.ts): E at the ice hole starts it, the cold clock shows on the
 * prompt line, E climbs out. Outlasting the three sauna-goers sends the "avantoWin" act. Needs the interiors, which
 * hold the plunge pose in the water while the dare runs.
 */
import { defineFeature } from "../features/context";
import { darePrompt, lastRival, MAX_STAY, rivalsIn, startDare, STRAY, wins, type Dare } from "./dare";

export default defineFeature("avanto", {
  after: ["interiors"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    let dare: Dare | null = null;
    let text = "";
    let shown = -1;
    let left = -1;

    const end = (quiet: boolean): void => {
      if (!dare) return;
      const d = dare;
      dare = null;
      interiors.plungeHold = false;
      if (quiet) return;
      const best = lastRival(d);
      const t = Math.floor(d.t);
      if (wins(d, d.t)) ctx.push({ type: "act", action: "avantoWin" });
      else
        ctx.toast(
          d.t >= MAX_STAY
            ? `The cold throws everyone out at ${MAX_STAY} s. ${best.name} was in for ${Math.floor(best.at)} s.`
            : `Out after ${t} s. ${best.name} stayed ${Math.floor(best.at)} s and says nothing, loudly.`,
          "info",
        );
    };

    interiors.dareHook = {
      label: (p) => (p.kind === "avanto" ? (dare ? "Climb out of the ice hole" : "Take the dare: stay in the ice hole") : null),
      use: (p) => {
        if (p.kind !== "avanto" || !dare) return false;
        end(false);
        return true;
      },
      begin: (s) => {
        // a rival's answer to the dare: the three of them wait for the player at the hole
        dare = startDare(s.rng, s.interior?.x ?? 0, s.interior?.z ?? 0);
        interiors.plungeHold = true;
        shown = -1;
        ctx.toast('Veikko: "Last one out buys the beer." Pirjo and Matti are already in.', "info");
      },
    };
    ctx.onPromptOverride((s) => {
      if (!dare || !s.interior) return null;
      const sec = Math.floor(dare.t);
      const n = rivalsIn(dare);
      if (sec !== shown || n !== left) {
        shown = sec;
        left = n;
        text = darePrompt(dare);
      }
      return text;
    });
    ctx.onFrame("player", (f) => {
      if (!dare) return;
      const s = f.state;
      if (!s.interior || s.player.mode !== "inside") return end(true);
      if (f.paused) return;
      dare.t += f.dt;
      if (dare.t >= MAX_STAY || Math.hypot(s.interior.x - dare.x, s.interior.z - dare.z) > STRAY) end(false);
    });
    ctx.debug("avanto", {
      get dare() {
        return dare;
      },
    });
    ctx.onDispose(() => {
      interiors.dareHook = null;
      interiors.plungeHold = false;
    });
  },
});
