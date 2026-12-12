/**
 * Achievements (src/achievements), loaded as its own chunk after the game starts. Published as "achievements"
 * once loaded, for the phone's achievements tile and the guide. The daily goals (src/daily) load as their own chunk
 * right after it, since they need the achievements, and are published as "daily".
 */
import { defineFeature } from "../features/context";
import { serialize } from "../sim";
import type { Daily } from "../daily";
import type { Achievements } from "./index";

declare module "../features/context" {
  interface Handles {
    achievements: Achievements;
  }
}

export default defineFeature("achvLoader", {
  after: ["net", "profiles", "phone", "scores"],
  mount(ctx) {
    const profiles = ctx.get("profiles");
    const scores = ctx.get("scores");
    const phone = ctx.get("phone");
    let achv: Achievements | null = null;
    let daily: Daily | null = null;
    const save = () => {
      if (ctx.playing()) profiles.save(ctx.state(), serialize(ctx.state()));
    };
    // the frame hook is added at once so it keeps its place in the order; it does nothing until the chunk has loaded
    ctx.onFrame("afterVehicles", (f) => {
      achv?.update(f.paused ? 0 : f.dt, f.state, f.active);
      daily?.update(f.paused ? 0 : f.dt, f.state, f.active);
    });
    void import("./index")
      .then((m) => {
        achv = new m.Achievements({
          world: ctx.world,
          net: ctx.get("net"),
          commands: ctx.commands,
          hud: ctx.hud,
          getState: ctx.state,
          char: () => profiles.playing,
          charIds: () => profiles.store.list.map((c) => c.id),
          pbs: (id) => scores.store.of(id).pb ?? {},
          save,
        });
        phone.achvApp = achv.phoneApp();
        ctx.provide("achievements", achv);
        const a = achv;
        profiles.carry("achv", { read: (id) => a.store.peek(id), write: (id, v) => a.adopt(id, v) });
        void import("../daily")
          .then((d) => {
            daily = new d.Daily({
              world: ctx.world,
              net: ctx.get("net"),
              commands: ctx.commands,
              hud: ctx.hud,
              getState: ctx.state,
              char: () => profiles.playing,
              save,
              achv: a,
              tile: phone.achvApp,
            });
            ctx.provide("daily", daily);
          })
          .catch((e) => console.warn("[daily] failed to load", e));
      })
      .catch((e) => console.warn("[achv] failed to load", e));
  },
});
