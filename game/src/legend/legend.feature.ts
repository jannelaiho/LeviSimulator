/**
 * Local Legend glue: adds the finale quests, layers the arcs over the quest givers (their line, the wheel tag, which
 * finales are offered), advances arcs when quests finish, grants favours and adds the Locals list to the Profile app.
 * Progress rules are in state.ts. Debug: window.__levi.legend.
 */
import { defineFeature } from "../features/context";
import { LOCAL_LEGEND_ENABLED } from "../flags";
import { addQuests, GIVERS, QUEST_BY_ID, type QuestDef } from "../quests/defs";
import type { SimState } from "../sim";
import { progOf } from "../sim/progress";
import { ARC_STEPS, ARCS, type Arc } from "./arcs";
import { FINALES } from "./finales";
import { FINALES_MORE } from "./finales-more";
import { STEP_QUESTS } from "./steps";
import { localsHtml } from "./locals";
import { advance, finaleOpen, giverLine, legendOf, standingOf, stepTag, titleOf } from "./state";

export default defineFeature(
  "legend",
  LOCAL_LEGEND_ENABLED && {
    after: ["quests", "profiles"],
    mount(ctx) {
      const quests = ctx.get("quests");
      const profiles = ctx.get("profiles");
      addQuests(STEP_QUESTS);
      addQuests(FINALES);
      addQuests(FINALES_MORE);

      /** the bar nearest Jonna, where her staff prices apply */
      const jonnaBar = (): string | undefined => {
        const at = quests.giverAt("bartender");
        if (!at) return undefined;
        let best: string | undefined;
        let bd = Infinity;
        for (const v of ctx.simWorld.features.venues) {
          if (v.kind !== "bar") continue;
          const d = Math.hypot(v.x - at.x, v.z - at.z);
          if (d < bd) {
            bd = d;
            best = v.id;
          }
        }
        return best;
      };

      /** Gives every finished arc its favour; safe to repeat, so it also repairs saves credited from old quests. */
      const grantFavours = (s: SimState): void => {
        const l = legendOf(s);
        for (const arc of ARCS) {
          if ((l.steps[arc.giver] ?? 0) < ARC_STEPS) continue;
          const f = arc.favour;
          if (f.kind === "wardrobe") {
            const p = progOf(s);
            if (!p.unlocked.includes(f.id)) p.unlocked.push(f.id);
          } else if (!l.bar) l.bar = jonnaBar();
        }
      };

      /** Advances the arc this quest belongs to; the words go on the quest-complete toast, so no new toast is added. */
      const finished = (s: SimState, def: QuestDef): string => {
        const a = advance(s, def.id);
        if (!a) return "";
        const name = GIVERS[a.arc.giver].name;
        let words: string;
        if (a.step >= ARC_STEPS) {
          grantFavours(s);
          words = ` ★ ${name}'s story is done. Favour: ${favourText(a.arc)}`;
        } else words = ` ★ ${name}'s story ${a.step}/${ARC_STEPS}.`;
        return a.after.id !== a.before.id ? `${words} You're now a ${a.after.name}.` : words;
      };

      quests.story = {
        open: (s, def) => finaleOpen(s, def.id),
        hello: (s, giver) => giverLine(s, giver),
        tag: (s, def) => stepTag(s, def),
        done: finished,
      };
      profiles.sections.push(localsHtml);

      // Credit old quests and repair favours once per character, before any quest can finish.
      let seen: SimState | null = null;
      ctx.onFrame("player", (f) => {
        if (f.state === seen) return;
        seen = f.state;
        grantFavours(seen);
      });

      ctx.debug("legend", {
        state: () => legendOf(ctx.state()),
        standing: () => standingOf(ctx.state()),
        title: () => titleOf(ctx.state()),
        /** runs the arc bookkeeping as if this quest had just been finished */
        finish: (id: string) => {
          const def = QUEST_BY_ID.get(id);
          return def ? finished(ctx.state(), def) : "";
        },
      });
      ctx.onDispose(() => {
        quests.story = null;
        const i = profiles.sections.indexOf(localsHtml);
        if (i >= 0) profiles.sections.splice(i, 1);
      });
    },
  },
);

function favourText(arc: Arc): string {
  return arc.favour.kind === "wardrobe" ? `${arc.favour.label}, in Phone → Profile → Wardrobe.` : `${arc.favour.label}.`;
}
