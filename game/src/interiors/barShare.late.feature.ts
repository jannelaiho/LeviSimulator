import type { QuestOp } from "../net/protocol";
import { defineFeature } from "../features/context";
import { senderInRoom } from "../net/heard";
import { ARM_QID } from "../net/protocol";
import { BARGAME_QID, boardMm, GAME_ARM, GAME_KARAOKE, resultLine } from "./barWire";
import { FriendDarts } from "./dartsView";

export default defineFeature("barShare", {
  after: ["quests", "interiors", "net", "events"],
  mount(ctx) {
    const net = ctx.get("net");
    const interiors = ctx.get("interiors");
    const events = ctx.get("events");
    const darts = new FriendDarts({
      scene: interiors.scene,
      layout: (s) => (s.interior ? interiors.layout(s.interior.id) : null),
    });
    const online = (): boolean => net.client.isOnline && net.selfId > 0;
    const send = (op: QuestOp, data: number[]): void => {
      if (online()) net.sendQuest(op, BARGAME_QID, data);
    };
    // a friend's message counts only while both of us stand in the same room
    const sameRoom = (id: number): boolean => senderInRoom(net.remotes.map, id, ctx.state().interior?.id);

    const nickOf = (id: number): string => net.remotes.map.get(id)?.nick || "A friend";
    const duel = interiors.bar.duel;
    duel.link = {
      send: (op, data) => net.sendQuest(op, ARM_QID, data),
      selfId: () => (online() ? net.selfId : 0),
      nick: nickOf,
      inRoom: sameRoom,
      company: () => {
        for (const id of net.remotes.map.keys()) if (id !== net.selfId && sameRoom(id)) return true;
        return false;
      },
    };
    duel.onChallenge = (host, bet) => {
      interiors.chatBubble(host, nickOf(host), bet ? `Who wants to arm wrestle? €${bet} on the table.` : "Who wants to arm wrestle?", false);
    };
    duel.onWatched = (winner, secs) => {
      interiors.chatBubble(winner, nickOf(winner), resultLine(GAME_ARM, 1, secs)!, false);
    };

    const stopArm = net.listenQuest(ARM_QID, (id, _nick, op, data) => {
      if (op === "leave" || op === "done" || sameRoom(id)) duel.onMsg(id, op, data, performance.now() / 1000);
    });
    const stopBarGame = net.listenQuest(BARGAME_QID, (id, nick, op, data) => {
      if (id === net.selfId || !sameRoom(id)) return;
      if (op === "mark" && data.length === 3) {
        const [, u, v] = data as number[];
        darts.add(id, u / 1000, v / 1000, ctx.state());
      } else if (op === "leave") darts.clear(id);
      else if (op === "done" && data.length === 3) {
        const line = resultLine(data[0], data[1], data[2]);
        if (line) interiors.chatBubble(id, nick || net.remotes.map.get(id)?.nick || "A friend", line, false);
      }
    });

    interiors.bar.share = {
      dart: (u, v) => send("mark", [0, boardMm(u), boardMm(v)]),
      clear: () => send("leave", [0]),
      result: (game, a, b) => send("done", [game, a, Math.max(0, Math.min(1000, Math.round(b)))]),
    };
    events.karaoke.onSung = (r) => send("done", [GAME_KARAOKE, Math.max(0, Math.min(1000, r.score)), 0]);

    ctx.onFrame("afterVehicles", (f) => {
      darts.frame(f.dt, ctx.state(), sameRoom);
      duel.tick(f.dt, performance.now() / 1000);
    });
    ctx.onDispose(() => {
      stopArm();
      stopBarGame();
      interiors.bar.share = null;
      duel.link = duel.onChallenge = duel.onWatched = null;
      events.karaoke.onSung = null;
      darts.clearAll();
    });
  },
});
