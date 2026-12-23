import { refreshTodayLines } from "../menu/todayLines";
import { defineFeature } from "../features/context";
import { serialize } from "../sim";
import { dayOf } from "../daily/clock";
import { StreakStore } from "../daily/streak";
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
    const streaks = new StreakStore(profiles.store.list.map((c) => c.id));
    let daily: Daily | null = null;
    profiles.carry("streak", {
      read: (id) => streaks.peek(id),
      write: (id, v) => {
        streaks.adopt(id, v, dayOf(daily?.now() ?? Date.now()));
        refreshTodayLines();
      },
    });
    let achv: Achievements | null = null;
    const save = () => !ctx.playing() || profiles.save(ctx.state(), serialize(ctx.state()));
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
              streaks,
              chosen: () => (profiles.playing ?? profiles.store.active)?.id ?? "",
              runs: () => !!ctx.maybe("dayrun")?.today(),
              ran: (char, day) => !!ctx.maybe("dayrun")?.ran(char, day),
              save,
              kept: (id) => profiles.store.isKept(id),
              cardDue: () => !!ctx.maybe("today")?.due(),
              away: (s) => !!ctx.maybe("airport")?.away(s),
              achv: a,
              tile: phone.achvApp,
            });
            ctx.provide("daily", daily);
            refreshTodayLines();
          })
          .catch((e) => console.warn("[daily] failed to load", e));
      })
      .catch((e) => console.warn("[achv] failed to load", e));
  },
});
