/**
 * Hands: handing things over, taking them, eating and drinking are shown, on the avatar, on other players and on
 * the NPC on the other side of a hand-over. The game state is untouched; see ./local.ts, ./remote.ts, ./pose.ts.
 */
import { defineFeature } from "../features/context";
import { remoteHands } from "../net/remotes";
import { GIVE_QID } from "../social/give";
import type { SimState } from "../sim";
import { handCue } from "./cue";
import { LocalHands } from "./local";
import { npcHandCount, stepNpcHands } from "./npcActs";
import { HANDS_QID, VESSEL, handsFromWire, type Vessel } from "./proto";
import { RemoteHands } from "./remote";
import { vesselOf } from "./timing";

declare module "../features/context" {
  interface Handles {
    hands: { local: LocalHands; remote: RemoteHands };
  }
}

/** what a player-to-player hand-over looks like in the hand (src/social/give.ts GiveKind) */
function giveVessel(kind: unknown, item: unknown): Vessel {
  if (kind === "drink") return VESSEL.glass;
  if (kind === "cig") return VESSEL.cig;
  if (kind === "pack") return VESSEL.pack;
  if (kind === "eur") return VESSEL.cash;
  return typeof item === "string" ? vesselOf(item) : VESSEL.card;
}

export default defineFeature("hands", {
  // net / quests: chains net.onQuest after the co-op quests set it; interiors: the room figure hook
  after: ["net", "quests", "interiors"],
  mount(ctx) {
    const net = ctx.get("net");
    const interiors = ctx.get("interiors");
    const av = ctx.avatar;
    const local = new LocalHands({
      getState: ctx.state,
      bodies: () => ctx.npcs.bodies,
      rightHand: (o) => {
        o.cup = av.hold.cup;
        o.weapon = av.hold.weapon || !!av.hold.gun;
        return o;
      },
      fight: (o) => {
        o.swing = !!av.fight?.swing;
        o.down = (av.fight?.downT ?? 0) > 0;
        return o;
      },
      roomAnim: () => interiors.playerAnim,
      send: (data) => net.sendQuest("pass", HANDS_QID, data),
    });
    const remote = new RemoteHands();

    handCue.fn = (c) => local.cue(c);
    av.hands = (t, mode, yaw, busy) => {
      const p = ctx.state().player;
      return local.pose(t, yaw, busy, mode === "walk" && !p.bench && Math.abs(p.speed) < 0.4);
    };
    interiors.playerHand = (p, yaw, turn) => local.roomPose(p, yaw, turn);
    remoteHands.pose = (id, p, g) => remote.pose(id, p, g);

    // where a player stands (for turning to face them): ourselves from the sim, others from their last state
    const at = (s: SimState, id: number): { x: number; z: number } | null => {
      if (id === net.selfId) return s.interior ? { x: s.interior.x, z: s.interior.z } : { x: s.player.x, z: s.player.z };
      const c = net.remotes.map.get(id)?.cur;
      return c ? { x: c.x, z: c.z } : null;
    };
    const faceFrom = (from: number, to: number): number => {
      const s = ctx.state();
      const a = at(s, from),
        b = at(s, to);
      if (!a || !b || Math.hypot(b.x - a.x, b.z - a.z) < 0.05) return NaN;
      return Math.atan2(-(b.x - a.x), -(b.z - a.z));
    };
    const half = (who: number, kind: "offer" | "give" | "take", v: Vessel, face: number, key: string, pocket: boolean) => {
      if (who === net.selfId) local.relay(kind, v, face, key, pocket);
      else remote.relay(who, kind, v, face, key, pocket);
    };

    // the "give" relay reaches every screen: the giver holds it out (open), both halves play on "done"
    const prev = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid === HANDS_QID) {
        const m = id !== net.selfId ? handsFromWire(op, data) : null;
        if (m) remote.announced(id, m);
      } else if (qid === GIVE_QID) {
        const peer = Number(data[0]),
          oid = Number(data[1]);
        if (Number.isFinite(peer) && Number.isFinite(oid)) {
          if (op === "open" || op === "done") {
            const v = giveVessel(data[2], data[3]);
            const key = `give:${id}:${oid}`;
            if (op === "open") half(id, "offer", v, faceFrom(id, peer), key, false);
            else {
              half(id, "give", v, faceFrom(id, peer), key, false);
              half(peer, "take", v, faceFrom(peer, id), key, data[2] !== "drink");
            }
          } else if (op === "leave") {
            // either side may send it: whichever of the two was holding something out puts it away
            for (const [giver, key] of [
              [id, `give:${id}:${oid}`],
              [peer, `give:${peer}:${oid}`],
            ] as const) {
              if (giver === net.selfId) local.endOffer(key);
              else remote.endOffer(giver, key);
            }
          }
        }
      }
      prev?.(id, nick, op, qid, data);
    };

    let pruneT = 0;
    ctx.onFrame("beforeAvatar", (f) => {
      if (!f.playing) return;
      local.update(f.dt, f.paused);
      stepNpcHands(f.paused ? 0 : f.dt);
      pruneT -= f.dt;
      if (pruneT <= 0) {
        pruneT = 5;
        remote.prune((id) => net.remotes.map.has(id));
      }
    });

    const handle = { local, remote };
    ctx.debug("hands", { ...handle, npcCount: npcHandCount, cur: () => local.q.cur });
    ctx.onDispose(() => {
      handCue.fn = null;
      av.hands = null;
      interiors.playerHand = null;
      remoteHands.pose = null;
    });
    return handle;
  },
});
