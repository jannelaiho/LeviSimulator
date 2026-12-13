/**
 * Darts, arm wrestling and karaoke seen by the other players in the same bar (messages in barWire.ts): your darts show
 * on their board, and how a game or a song went shows over your head. Wraps net.onQuest, so it comes after the quests.
 */
import { defineFeature } from "../features/context";
import { MINIGAME_SHARE_ENABLED } from "../flags";
import { BARGAME_QID, boardMm, GAME_KARAOKE, resultLine } from "./barWire";
import { FriendDarts } from "./dartsView";

export default defineFeature(
  "barShare",
  MINIGAME_SHARE_ENABLED && {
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
      const send = (op: string, data: number[]): void => {
        if (online()) net.sendQuest(op, BARGAME_QID, data);
      };
      // a friend's message counts only while both of us stand in the same room
      const sameRoom = (id: number): boolean => {
        const here = ctx.state().interior?.id;
        return !!here && net.remotes.map.get(id)?.cur?.interior === here;
      };

      const prev = net.onQuest;
      net.onQuest = (id, nick, op, qid, data) => {
        if (qid !== BARGAME_QID) return prev?.(id, nick, op, qid, data);
        if (id === net.selfId || !sameRoom(id)) return;
        if (op === "mark" && data.length === 3) {
          const [, u, v] = data as number[];
          darts.add(id, u / 1000, v / 1000, ctx.state());
        } else if (op === "leave") darts.clear(id);
        else if (op === "done" && data.length === 3) {
          const line = resultLine(data[0], data[1], data[2]);
          if (line) interiors.chatBubble(id, nick || net.remotes.map.get(id)?.nick || "A friend", line, false);
        }
      };

      interiors.bar.share = {
        dart: (u, v) => send("mark", [0, boardMm(u), boardMm(v)]),
        clear: () => send("leave", [0]),
        result: (game, a, b) => send("done", [game, a, Math.max(0, Math.min(1000, Math.round(b)))]),
      };
      events.karaoke.onSung = (r) => send("done", [GAME_KARAOKE, Math.max(0, Math.min(1000, r.score)), 0]);

      ctx.onFrame("afterVehicles", (f) => darts.frame(f.dt, ctx.state(), sameRoom));
      ctx.onDispose(() => {
        interiors.bar.share = null;
        events.karaoke.onSung = null;
        darts.clearAll();
      });
    },
  },
);
