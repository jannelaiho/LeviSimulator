import { audio } from "../audio";
import { defineFeature } from "../features/context";
import { SOUP_QID, validSoupCall } from "../net/soupProto";
import { hourOfDay } from "../sim/state";
import type { SimState } from "../sim/types";
import { wx } from "../weather/state";
import { MustardRow } from "./row";
import { soupSim } from "./sim";

declare module "../features/context" {
  interface Handles {
    peasoup: { pushes: () => number };
  }
}

const HEAR_M = 90;
const HIP_M = 0.9;

export default defineFeature("peasoup", {
  after: ["net", "interiors", "events"],
  mount(ctx) {
    const net = ctx.get("net");
    const interiors = ctx.get("interiors");
    const { rules } = ctx.get("events");
    const at = { x: 0, y: 0, z: 0 };
    let state: SimState | null = null;
    let seen = 0;
    let pushes = 0;

    const toot = (x: number, y: number, z: number): void => {
      at.x = x;
      at.y = y + HIP_M;
      at.z = z;
      audio.play("toot", at, { variant: Math.floor(Math.random() * 3), pitch: 0.9 + Math.random() * 0.25 });
    };
    const heard = (x: number, z: number): boolean => {
      for (const r of net.remotes.list) if (r.cur && Math.hypot(r.cur.x - x, r.cur.z - z) < HEAR_M) return true;
      return false;
    };
    const row = new MustardRow({ people: () => interiors.lifeView.activeSpots, say: (spot, who, text) => interiors.sayFrom(spot, who, text) });

    const held = (s: SimState): boolean => !!ctx.maybe("race")?.busy() || !!ctx.maybe("dayrun")?.busy() || rules.slalomStatus(s) !== null;
    soupSim.held = held;

    ctx.onFrame("afterNpcs", (f) => {
      const s = f.state;
      const n = s.soup?.pushes ?? 0;
      if (s !== state) {
        state = s;
        seen = n;
      }
      if (n > seen) {
        const p = s.player;
        pushes += n - seen;
        toot(p.x, p.y, p.z);
        if (heard(p.x, p.z)) net.sendQuest("mark", SOUP_QID, []);
      }
      seen = n;
      if (!f.paused) row.update(f.dt, interiors.currentId, wx.season, hourOfDay(s));
    });
    const stopListening = net.listenQuest(SOUP_QID, (id, _nick, op, data) => {
      const from = id === net.selfId ? null : net.remotes.map.get(id)?.cur;
      if (from && !from.interior && from.mode === "ski" && validSoupCall(op, data)) toot(from.x, from.y, from.z);
    });
    ctx.onDispose(() => {
      stopListening();
      if (soupSim.held === held) soupSim.held = null;
    });
    return { pushes: () => pushes };
  },
});
