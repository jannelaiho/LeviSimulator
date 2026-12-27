import { audio } from "../audio";
import { defineFeature } from "../features/context";
import { VESSEL } from "../hands/proto";
import { Clinks } from "./clinks";
import { CLINK_OP, CLINK_QID } from "./proto";
import { type Seats, whereSeated } from "./seated";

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
    const seats: Seats = {
      selfId: () => net.selfId,
      look: () => ctx.avatar.look,
      settling: () => !!ctx.avatar.settle,
      roomSeat: (s, id) => interiors.settledSeat(s, id),
      friend: (id) => net.remotes.map.get(id),
    };
    const clinks = new Clinks({
      selfId: () => net.selfId,
      friends: () => net.remotes.map,
      send: (peer) => net.sendQuest(CLINK_OP, CLINK_QID, [peer]),
      listen: (heard) => net.listenQuest(CLINK_QID, heard),
      getState: ctx.state,
      build: () => ctx.avatar.look,
      cupIndoors: () => interiors.holdsCup,
      handsFree: () => hands.local.canCue(),
      seat: (id, out) => whereSeated(out, id, ctx.state(), seats),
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
