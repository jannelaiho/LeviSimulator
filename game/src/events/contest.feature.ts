import { defineFeature } from "../features/context";
import { Contests } from "./contest";
import { CONTEST_QID } from "./contestWire";

export default defineFeature("contest", {
  after: ["net", "quests", "events"],
  mount(ctx) {
    const net = ctx.get("net");
    const { rules } = ctx.get("events");
    const contests = new Contests({
      send: (op, data) => net.sendQuest(op, CONTEST_QID, data),
      selfId: () => net.selfId,
      online: () => net.client.isOnline,
      here: (id) => net.remotes.map.has(id),
      known: (contest) => rules.knownContest(ctx.state().time, contest),
    });
    rules.friends = contests;
    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      contests.welcome(resumed);
    };
    ctx.onDispose(() => {
      net.onWelcome = prevWelcome;
      rules.friends = null;
    });
    ctx.onDispose(
      net.listenQuest(CONTEST_QID, (id, nick, op, data) => {
        if (id !== net.selfId) contests.receive(id, nick, op, data, performance.now());
      }),
    );
    ctx.debug("contests", contests);
  },
});
