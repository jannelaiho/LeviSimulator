import { defineFeature } from "../features/context";
import type { PlayerMode } from "../sim/types";
import { bendyPoles } from "./bendyPoles";

const BODY_M = 0.4;
const VEHICLE_M = 1;
const AWAY = 1e9;

type Going = PlayerMode | "ride";

const reach = (mode: Going): number => (mode === "drive" ? VEHICLE_M : mode === "walk" || mode === "ski" || mode === "crashed" ? BODY_M : 0);

interface Was {
  x: number;
  z: number;
}

export default defineFeature("bendyPoles", {
  after: ["net"],
  mount(ctx) {
    const net = ctx.get("net");
    const own: Was = { x: AWAY, z: AWAY };
    const friends = new Map<number, Was>();
    const go = (was: Was, x: number, y: number, z: number, mode: Going, dt: number): void => {
      const r = reach(mode);
      if (r > 0) bendyPoles.pass(was.x, was.z, x, z, y, r, dt);
      was.x = x;
      was.z = z;
    };
    ctx.onFrame("afterRemotes", (f) => {
      if (f.paused) return;
      const p = f.state.player;
      go(own, p.x, p.y, p.z, f.state.interior ? "inside" : p.mode, f.dt);
      for (const r of net.remotes.map.values()) {
        const c = r.cur;
        if (!c) continue;
        let was = friends.get(r.id);
        if (!was) friends.set(r.id, (was = { x: AWAY, z: AWAY }));
        go(was, c.x, c.y, c.z, c.interior ? "inside" : c.mode, f.dt);
      }
      bendyPoles.step(f.dt);
    });
  },
});
