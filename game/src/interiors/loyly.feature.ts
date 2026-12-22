import { defineFeature } from "../features/context";
import { LOYLY_QID } from "./loylyWire";

const SEND_EVERY_MS = 1500;

export default defineFeature("loyly", {
  after: ["interiors", "net"],
  mount(ctx) {
    const net = ctx.get("net");
    const interiors = ctx.get("interiors");
    let sentAt = -Infinity;
    const sameRoom = (id: number): boolean => {
      const here = ctx.state().interior?.id;
      return !!here && net.remotes.map.get(id)?.cur?.interior === here;
    };
    interiors.onLoyly = () => {
      const now = performance.now();
      if (now - sentAt < SEND_EVERY_MS || ![...net.remotes.map.keys()].some(sameRoom)) return;
      if (net.sendQuest("mark", LOYLY_QID, [])) sentAt = now;
    };
    const stopListening = net.listenQuest(LOYLY_QID, (id, _nick, op) => {
      if (op === "mark" && id !== net.selfId && sameRoom(id)) interiors.loyly();
    });
    ctx.onDispose(() => {
      stopListening();
      interiors.onLoyly = null;
    });
  },
});
