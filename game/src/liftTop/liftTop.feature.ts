import { defineFeature } from "../features/context";
import { BOTH_SIDES, type OtherPlayer, OUTWARD, stepOff } from "./rules";

const MAX_STEP_M = 1.2;
const BODY_M = 0.6;
const DOOR_M = 16;

export default defineFeature("liftTop", {
  after: ["net"],
  mount(ctx) {
    const net = ctx.get("net");
    const chair = { x: 0, z: 0 };
    let lift: string | null = null;
    ctx.onTick("preStep", (t) => {
      const p = t.state.player;
      lift = p.mode === "lift" ? p.liftId : null;
      chair.x = p.x;
      chair.z = p.z;
    });
    ctx.onTick("afterStep", (t) => {
      const p = t.state.player;
      if (!lift || p.mode === "lift" || p.liftDrop || !net.client.isOnline) return;
      const path = ctx.simWorld.liftPath(lift);
      if (!path) return;
      const early = p.liftS < path.total;
      const outX = p.x - chair.x;
      const outZ = p.z - chair.z;
      const out = Math.hypot(outX, outZ);
      if (early && (path.type !== "gondola" || t.state.interior || out < 0.1 || out > DOOR_M)) return;
      const others: OtherPlayer[] = [];
      for (const r of net.remotes.map.values()) {
        const c = r.cur;
        if (c && !c.interior && c.mode !== "drive" && c.mode !== "ride") others.push({ id: r.id, x: c.x, z: c.z, riding: c.mode === "lift" });
      }
      if (!others.length) return;
      const a = path.points[path.points.length - 2];
      const b = path.points[path.points.length - 1];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      const w = ctx.simWorld;
      const onRoad = w.isOnRoad(p.x, p.z);
      const side = early ? { x: outX / out, z: outZ / out } : { x: -(b.z - a.z) / l, z: (b.x - a.x) / l };
      const at = stepOff(net.selfId, p, side, early ? OUTWARD : BOTH_SIDES, chair, others, (x, z) => {
        const y = w.heightAt(x, z);
        return Math.abs(y - p.y) <= MAX_STEP_M && !w.collide({ x, y, z }, BODY_M) && (onRoad || !w.isOnRoad(x, z));
      });
      if (at.x === p.x && at.z === p.z) return;
      p.x = at.x;
      p.z = at.z;
      p.y = w.heightAt(at.x, at.z);
    });
  },
});
