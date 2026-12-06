/**
 * Radio Poronkusema (src/radio): the station in cars, huts and bars. Loaded as its own chunk after startup.
 */
import { defineFeature } from "../features/context";
import type { Look } from "../npc/rig";
import { RADIO_ENABLED } from "../flags";

export default defineFeature(
  "radio",
  RADIO_ENABLED && {
    after: ["net", "events"],
    mount(ctx) {
      const net = ctx.get("net");
      const events = ctx.get("events");
      void import("./index")
        .then((m) =>
          m.installRadio({
            toast: (t) => ctx.toast(t, "info"),
            net: net as never,
            events: events as never,
            npcs: ctx.npcs as never,
            jacket: () => (ctx.avatar as unknown as { look?: Look }).look?.jacket?.getHex() ?? null,
          }),
        )
        .catch((e) => console.warn("[radio] failed to load", e));
    },
  },
);
