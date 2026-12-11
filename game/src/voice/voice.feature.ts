/**
 * Proximity voice chat and phone calls (src/voice), loaded as its own chunk. Off until the player opts in, and
 * only during a trip, never on the title screen or in the arrival cinematic.
 */
import { defineFeature } from "../features/context";
import { VIDEO_CALLS_ENABLED } from "../flags";
import type { CallManager } from "./calls";

export default defineFeature("voice", {
  after: ["net", "interiors", "profiles"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    const profiles = ctx.get("profiles");
    let calls: CallManager | null = null;
    // the call picture is drawn into the game's canvas before the frame covers it (voice/video.ts)
    if (VIDEO_CALLS_ENABLED) ctx.onFrame("afterRemotes", (f) => !f.bg && calls?.frame(f.dt));
    void Promise.all([import("./index"), VIDEO_CALLS_ENABLED ? import("./video") : null])
      .then(([m, vm]) =>
        m.installVoice({
          net: ctx.get("net"),
          getState: ctx.state,
          active: ctx.active,
          doorOf: (id) => interiors.interiorWorld(id)?.door ?? null,
          camera: ctx.camera,
          interiorTag: (id) => interiors.remoteTag(id),
          profileId: () => profiles.playing?.id ?? "",
          phone: () => ctx.maybe("phone") ?? null,
          covered: () => ctx.ui.overlayOpen(),
          video: vm
            ? new vm.CallVideo({
                renderer: ctx.renderer,
                scene: ctx.scene,
                heightAt: (x, z) => ctx.world.heightAt(x, z),
                forestDensityAt: ctx.world.forestDensityAt,
              })
            : undefined,
        }),
      )
      .then((v) => {
        calls = v.calls;
        ctx.get("notifier").dnd = () => v.calls.dnd;
      })
      .catch((e) => console.warn("[voice] failed to load", e));
  },
});
