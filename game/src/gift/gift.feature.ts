/**
 * Fire skis from the Founding Tester gift (src/gift/gift.ts): embers behind the skis of the local player and of
 * remote players whose skis carry the gift colour.
 */
import { defineFeature } from "../features/context";
import { Embers } from "./embers";
import { FOUNDER_GEAR } from "./gift";

export default defineFeature("gift", {
  after: ["net", "skiSpray"],
  mount(ctx) {
    const embers = new Embers(ctx.scene);
    const net = ctx.get("net");
    const canvas = ctx.renderer.domElement;
    let acc = 0;
    ctx.onFrame(
      "afterRemotes",
      (f) => {
        const dt = f.paused || !f.playing ? 0 : f.dt;
        acc = Math.min(acc + dt * 40, 2);
        const emit = acc >= 1;
        if (emit) acc -= 1;
        if (emit) {
          const s = f.state;
          const p = s.player;
          if (
            p.mode === "ski" &&
            p.grounded &&
            !p.butt &&
            !s.interior &&
            !s.stats.xcSkis &&
            Math.hypot(p.vx, p.vz) > 3 &&
            ctx.avatar.gearColor.getHex() === FOUNDER_GEAR
          )
            embers.emit(p.x, p.y, p.z);
          for (const r of net.remotes.map.values()) {
            if (
              !r.visible ||
              r.cur?.mode !== "ski" ||
              r.cur.speed < 3 ||
              r.cur.y > ctx.world.heightAt(r.head.x, r.head.z) + 0.6 ||
              r.look.gear.getHex() !== FOUNDER_GEAR
            )
              continue;
            embers.emit(r.head.x, ctx.world.heightAt(r.head.x, r.head.z), r.head.z);
          }
        }
        embers.update(dt, canvas.height);
      },
      { after: ["skiSpray"] },
    );
  },
});
