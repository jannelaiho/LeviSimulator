import { defineFeature } from "../features/context";
import { NPC_SHARE_ENABLED } from "../flags";
import { npcHook } from "../net/client";
import { NpcShare } from "./share";

declare module "../features/context" {
  interface Handles {
    npcShare: NpcShare;
  }
}

export default defineFeature(
  "npcShare",
  NPC_SHARE_ENABLED && {
    after: ["net", "encounters"],
    mount(ctx) {
      const net = ctx.get("net");
      const enc = ctx.get("encounters");
      const share = new NpcShare({
        npcs: ctx.npcs,
        net,
        world: ctx.world,
        scene: ctx.scene,
        camera: ctx.camera,
        getState: ctx.state,
        send: (m) => net.client.send(m),
        openText: (code) => enc.openText(code),
      });
      enc.onOpen = (b, code) => share.said(b, code);
      npcHook.on = (m) => share.onWire(m);
      ctx.onFrame("afterRemotes", (f) => {
        if (!f.bg) share.frame(f.paused ? 0 : f.dt, f.playing && !f.paused, !!f.state.interior);
      });
      ctx.debug("npcShare", share);
      ctx.onDispose(() => {
        npcHook.on = null;
        enc.onOpen = null;
      });
      return share;
    },
  },
);
