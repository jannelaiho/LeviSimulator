import { defineFeature } from "../features/context";
import { senderNear } from "../net/heard";
import { IceShare, MAKER_M } from "./iceShare";
import { ICEHOLE_QID } from "./iceShareProto";

const CHECK_S = 0.4;

export default defineFeature("iceshare", {
  after: ["net", "quests"],
  mount(ctx) {
    const net = ctx.get("net");
    const share = new IceShare(
      (op, data) => net.sendCatchUp(op, ICEHOLE_QID, data),
      (from, x, z) => senderNear(net.remotes.map, from, x, z, MAKER_M),
    );
    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      share.welcome(ctx.state(), resumed, performance.now());
    };
    ctx.onDispose(() => {
      net.onWelcome = prevWelcome;
    });
    ctx.onDispose(
      net.listenQuest(ICEHOLE_QID, (id, _nick, op, data) => {
        if (id !== net.selfId) share.receive(ctx.state(), ctx.simWorld.features, id, op, data, performance.now());
      }),
    );
    let wait = 0;
    ctx.onFrame("late", (f) => {
      wait -= f.dt;
      if (wait > 0) return;
      wait = CHECK_S;
      if (net.client.isOnline) share.tick(f.state, performance.now());
    });
  },
});
