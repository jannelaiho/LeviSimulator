import { defineFeature } from "../features/context";
import { WEBCAMS_ENABLED } from "../flags";
import { webcamsOf } from "./cams";
import { camFromPath } from "./names";
import { Webcams } from "./webcams";

declare module "../features/context" {
  interface Handles {
    webcams: Webcams;
  }
}

export default defineFeature(
  "webcams",
  WEBCAMS_ENABLED && {
    after: ["title", "profiles", "net", "worldClock", "interiors"],
    mount(ctx) {
      const title = ctx.get("title");
      const profiles = ctx.get("profiles");
      const cams = new Webcams({
        interiors: ctx.get("interiors"),
        cams: webcamsOf(ctx.world.features, (x, z) => ctx.world.heightAt(x, z)),
        camera: ctx.camera,
        parent: ctx.hud.root,
        net: ctx.get("net"),
        worldClock: ctx.get("worldClock"),
        avatar: ctx.avatar,
        rig: ctx.rig,
        heightAt: (x, z) => ctx.world.heightAt(x, z),
        state: ctx.state,
        commands: ctx.commands,
        leaveTitle: () => title.hide(),
        backToTitle: () => {
          title.show();
          profiles.toTitle();
        },
      });
      profiles.addTitleLink("KeyC", "C", "Watch the slope webcams", () => {
        if (!ctx.playing()) cams.open();
      });
      ctx.onWorldLive(() => cams.active);
      // a camera's link (/cam/<id>) opens the game straight on that camera, once the world is running
      let linked = camFromPath(location.pathname);
      ctx.onFrame("afterVehicles", (f) => {
        if (linked && !ctx.playing()) {
          const i = cams.d.cams.findIndex((c) => c.id === linked);
          linked = null;
          if (i >= 0) cams.open(i, true);
        }
        cams.tick(f.dt);
      });
      ctx.onFrame("player", () => cams.hideAvatar());
      ctx.onFrame("sky", () => cams.aim());
      ctx.debug("webcams", cams);
      return cams;
    },
  },
);
