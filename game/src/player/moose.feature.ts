import { horn } from "../drive/audio";
import { defineFeature } from "../features/context";
import { HORN_QID, validHornCall } from "../net/hornProto";
import { VEHICLES } from "../net/protocol";
import { FriendNoise } from "./friendNoise";
import { MooseGlue } from "./mooseGlue";

declare module "../features/context" {
  interface Handles {
    moose: MooseGlue;
  }
}

export default defineFeature("moose", {
  after: ["bear", "wheels", "brawl", "net"],
  mount(ctx) {
    const wheels = ctx.get("wheels");
    const brawl = ctx.get("brawl");
    const moose = new MooseGlue({
      npcs: ctx.npcs,
      drive: ctx.drive,
      getState: ctx.state,
      emote: () => wheels.emote,
      down: () => brawl.down,
      toast: ctx.toast,
    });
    const net = ctx.get("net");
    const friends = new FriendNoise({
      herd: ctx.npcs.moose,
      kinds: VEHICLES,
      send: () => void net.sendQuest("mark", HORN_QID, []),
      sound: (kind, x, y, z) => horn(kind, { x, y: y + 1, z }),
    });
    ctx.drive.honkListeners.push((v) => friends.honk(v.kind, v.x, v.z));
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.paused) friends.watch(net.remotes.list);
    });
    ctx.onDispose(
      net.listenQuest(HORN_QID, (id, _nick, op, data) => {
        if (id !== net.selfId && validHornCall(op, data)) friends.heard(net.remotes.map.get(id));
      }),
    );
    ctx.debug("moose", moose);
    return moose;
  },
});
