import { audio } from "../audio";
import { defineFeature } from "../features/context";
import { VESSEL } from "../hands/proto";
import { Clinks } from "./clinks";
import { isHotTubSeat } from "../world/seats";
import { CLINK_OP, CLINK_QID } from "./proto";
import { onBench, onRoomSeat } from "./seated";

declare module "../features/context" {
  interface Handles {
    clink: Clinks;
  }
}

const HEARD_REF_M = 4;

export default defineFeature("clink", {
  after: ["net", "hands", "interiors"],
  mount(ctx) {
    const net = ctx.get("net");
    const hands = ctx.get("hands");
    const interiors = ctx.get("interiors");
    const clinks = new Clinks({
      selfId: () => net.selfId,
      friends: () => net.remotes.map,
      send: (peer) => net.sendQuest(CLINK_OP, CLINK_QID, [peer]),
      listen: (heard) => net.listenQuest(CLINK_QID, heard),
      getState: ctx.state,
      build: () => ctx.avatar.look,
      cupIndoors: () => interiors.holdsCup,
      handsFree: () => hands.local.canCue(),
      seat: (id, out) => {
        const s = ctx.state();
        if (id === net.selfId) {
          if (s.interior) return onRoomSeat(out, interiors.settledSeat(s), ctx.avatar.look);
          const b = s.player.bench;
          if (!b || isHotTubSeat(b.key) || ctx.avatar.settle) return false;
          return onBench(out, b.x, s.player.y, b.z, b.yaw, b.h, ctx.avatar.look.scale);
        }
        const r = net.remotes.map.get(id);
        const c = r?.cur;
        if (!r || !c) return false;
        if (c.interior) return onRoomSeat(out, interiors.settledSeat(s, id), r.look);
        return onBench(out, c.x, c.y, c.z, c.yaw, r.benchSat, r.look.scale);
      },
      seatIdle: (s) => interiors.seatIdle(s),
      move: (id, kind, face, key, hold, to) => {
        if (id === net.selfId) hands.local.relay(kind, VESSEL.glass, face, key, false, hold, to);
        else hands.remote.relay(id, kind, VESSEL.glass, face, key, false, hold, to);
      },
      sound: (x, y, z, indoors) => {
        if (indoors) audio.play("glass", null, { gain: 0.7 });
        else audio.playOutdoors("glass", x, y, z, { gain: 0.9, ref: HEARD_REF_M });
      },
    });
    ctx.onFrame("beforeAvatar", (f) => {
      if (f.playing) clinks.update(f.dt);
    });
    ctx.debug("clink", clinks);
    ctx.onDispose(() => clinks.dispose());
    return clinks;
  },
});
