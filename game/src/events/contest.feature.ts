import { defineFeature } from "../features/context";
import { Contests } from "./contest";
import { CONTEST_QID } from "./contestWire";

/** longer than the 4 s between the messages of a player who stands still */
const HEARD_MS = 6000;

export default defineFeature("contest", {
  after: ["net", "quests", "events"],
  mount(ctx) {
    const net = ctx.get("net");
    const { rules } = ctx.get("events");
    const contests = new Contests({
      send: (op, data) => net.sendCatchUp(op, CONTEST_QID, data),
      selfId: () => net.selfId,
      online: () => net.client.isOnline,
      here: (id) => !!net.remotes.map.get(id)?.heardWithin(net.remotes.serverNow(), HEARD_MS),
      known: (contest) => rules.knownContest(ctx.state().time, contest),
    });
    rules.friends = contests;
    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      rules.recallBest(ctx.state());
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
