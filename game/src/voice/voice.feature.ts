/**
 * Proximity voice chat and phone calls (src/voice), loaded as its own chunk. Off until the player opts in, and
 * only during a trip, never on the title screen or in the arrival cinematic.
 */
import { defineFeature } from "../features/context";
import { VOICE_ENABLED } from "../flags";

export default defineFeature(
  "voice",
  VOICE_ENABLED && {
    after: ["net", "interiors", "profiles"],
    mount(ctx) {
      const interiors = ctx.get("interiors");
      const profiles = ctx.get("profiles");
      void import("./index")
        .then((m) =>
          m.installVoice({
            net: ctx.get("net"),
            getState: ctx.state,
            active: ctx.active,
            doorOf: (id) => interiors.interiorWorld(id)?.door ?? null,
            camera: ctx.camera,
            interiorTag: (id) => interiors.remoteTag(id),
            profileId: () => profiles.playing?.id ?? "",
            // the phone is built after this mounts; calls only look for it once one rings
            phone: () => ctx.maybe("phone") ?? null,
            covered: () => ctx.ui.menuOpen() || !!ctx.maybe("phone")?.isOpen,
          }),
        )
        // Do-not-disturb on the phone turns notification banners into badges
        .then((v) => void (ctx.get("notifier").dnd = () => v.calls.dnd))
        .catch((e) => console.warn("[voice] failed to load", e));
    },
  },
);
