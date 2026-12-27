import { defineFeature } from "../features/context";
import { calmMotion } from "../comfort/motion";
import { eyesFit } from "../player/ownEyes";
import { newYearShells } from "./newYearNow";
import { SkyTilt } from "./skyTilt";
import { mountSeasonWx, type SeasonWx } from "./mount";

declare module "../features/context" {
  interface Handles {
    season: SeasonWx;
  }
}

const STANDING_MPS = 0.3;

export default defineFeature("season", {
  after: ["events", "interiors", "skiHire", "wheels", "hands", "net"],
  mount(ctx) {
    const events = ctx.get("events");
    const season = mountSeasonWx({
      scene: ctx.scene,
      world: ctx.world,
      places: events.rules.P,
      extras: ctx.npcs.extras as ((c: unknown) => void)[],
      achieve: (s, k) => events.rules.achieve(s, k),
      replan: () => events.rules.clearPlans(),
      villageShow: (now) => !!events.rules.active(now, "fireworks"),
      wheels: ctx.get("wheels"),
      hands: ctx.get("hands").local,
      net: ctx.get("net"),
      cheerIndoors: (seconds) => ctx.get("interiors").fight.celebrate(seconds),
    });
    const canvas = ctx.renderer.domElement;
    ctx.onFrame("sky", (f) => {
      const still = f.paused || !f.playing;
      season.update(still ? 0 : f.dt, f.state, ctx.camera, canvas.height, still);
    });
    const [left, right] = season.sites.main;
    const { rig } = ctx;
    const tilt = new SkyTilt(events.rules.P.square, [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2]);
    ctx.onFrame("afterVehicles", (f) => {
      const { state, dt } = f;
      const p = state.player;
      if (state.interior) tilt.drop(rig);
      else if (!f.paused && f.playing)
        tilt.update(rig, p.x, p.z, newYearShells(), p.speed < STANDING_MPS && p.mode !== "lift" && !rig.selfie && eyesFit(state, rig, false), calmMotion(), dt);
    });
    return season;
  },
});
