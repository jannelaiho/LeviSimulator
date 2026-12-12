/**
 * One Yeti for the whole room (share.ts): the rumour, the search circle and the creature are the same for every player
 * in it. Each player still takes their own photo.
 */
import { defineFeature } from "../features/context";
import { YETI_SHARE_ENABLED } from "../flags";
import { YETI_QID, YetiShare } from "./share";

declare module "../features/context" {
  interface Handles {
    yetiShare: YetiShare;
  }
}

/** the modes in which a player can meet the creature, as the Yeti feature counts them for its own player */
const OUT_MODES = new Set(["walk", "ski", "drive"]);

export default defineFeature(
  "yetiShare",
  YETI_SHARE_ENABLED && {
    after: ["yeti", "net"],
    mount(ctx) {
      const net = ctx.get("net");
      const yeti = ctx.get("yeti");
      const share = new YetiShare(
        {
          self: () => (net.client.isOnline ? net.selfId : 0),
          send: (op, data) => net.sendQuest(op, YETI_QID, data),
          present: (id) => net.remotes.map.has(id),
          alone: () => net.remotes.map.size === 0,
        },
        yeti,
      );
      const now = (): number => performance.now() / 1000;
      const prevQ = net.onQuest;
      net.onQuest = (id, nick, op, qid, data) => {
        if (qid === YETI_QID) share.onMsg(id, op, data, now());
        else prevQ?.(id, nick, op, qid, data);
      };
      const heir = { id: 0, d: 0 };
      // bound once: the remotes are walked every frame without making a new iterator or closure
      const nearer = (r: { cur: { x: number; z: number; interior: string; mode: string } | null }, id: number): void => {
        const c = r.cur;
        if (!c || c.interior || !OUT_MODES.has(c.mode)) return;
        const d = Math.hypot(c.x - yeti.brain.x, c.z - yeti.brain.z);
        if (d < heir.d) {
          heir.id = id;
          heir.d = d;
        }
      };
      // before the Yeti moves this frame, so a handover happens before an owner walking indoors sends it home
      ctx.onFrame("sky", (f) => {
        // on while paused too: a player studying the search circle on the map still owns the creature
        if (!f.playing) return;
        const p = f.state.player;
        const b = yeti.brain;
        const outdoors = !f.state.interior && OUT_MODES.has(p.mode);
        const mine = yeti.active && outdoors ? Math.hypot(p.x - b.x, p.z - b.z) : Number.POSITIVE_INFINITY;
        heir.id = 0;
        heir.d = Number.POSITIVE_INFINITY;
        if (yeti.active && share.role === "owner") net.remotes.map.forEach(nearer);
        share.tick(now(), mine, heir.id ? heir : null);
      });
      ctx.debug("yetiShare", share);
      ctx.onDispose(() => {
        net.onQuest = prevQ;
      });
      return share;
    },
  },
);
