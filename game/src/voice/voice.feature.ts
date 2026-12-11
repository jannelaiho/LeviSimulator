/**
 * Proximity voice chat and phone calls (src/voice), loaded as its own chunk. Off until the player opts in, and
 * only during a trip, never on the title screen or in the arrival cinematic.
 */
import { defineFeature } from "../features/context";
import { TOUCH_ARC_ENABLED, VIDEO_CALLS_ENABLED } from "../flags";
import { TOUCH } from "../ui/device";
import type { EquipSlot } from "../player/wheels";
import { voiceApi } from "./flag";
import type { CallManager } from "./calls";

export default defineFeature("voice", {
  after: ["net", "interiors", "profiles", "wheels"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    const profiles = ctx.get("profiles");
    let calls: CallManager | null = null;
    // the phone's arc layout has no Talk button; the equipment wheel carries it, and a tap there starts or stops talking
    if (TOUCH && TOUCH_ARC_ENABLED) {
      let talking = false;
      const NONE: EquipSlot[] = [];
      const slot: EquipSlot = { icon: "🎙️", label: "Talk", group: "hands", run: () => {} };
      slot.run = () => {
        const pill = voiceApi.talkPill?.() ?? "talk";
        if (pill === "talk") talking = !talking;
        voiceApi.setTalking?.(pill === "talk" ? talking : true);
      };
      ctx.get("wheels").equipExtras.push(() => {
        if (!voiceApi.available?.()) return NONE;
        const pill = voiceApi.talkPill?.() ?? "talk";
        slot.label = pill === "talk" ? (talking ? "Stop talking" : "Talk") : pill === "mute" ? "Mute" : "Unmute";
        return [slot];
      });
    }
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
