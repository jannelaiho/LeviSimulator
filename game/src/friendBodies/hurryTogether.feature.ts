import { defineFeature } from "../features/context";
import { liftSpeed } from "../sim/physics";
import { escapeHtml } from "../ui/escapeHtml";
import { HurryTogether } from "./hurryTogether";

const TOLD_S = 5;

export default defineFeature("hurryTogether", {
  after: ["net", "friendBodies"],
  mount(ctx) {
    const { remotes, client } = ctx.get("net");
    const net = ctx.get("net");
    const together = new HurryTogether();
    let leader = -1;
    let note = "";
    ctx.onTick("beforeStep", ({ state, dt }) => {
      const { liftId } = state.player;
      const path = client.isOnline && liftId ? ctx.simWorld.liftPath(liftId) : null;
      const moved = together.step(state, path, remotes.list, remotes.lift, net.selfId, remotes.serverNow(), dt);
      if (moved && path && liftId) ctx.world.hurryLift(liftId, moved / liftSpeed(path.type));
      if (together.leader === leader) return;
      leader = together.leader;
      const nick = remotes.map.get(leader)?.nick;
      note = nick ? `${escapeHtml(nick)} hurries the lift · <b>Space</b> to go slower` : "";
    });
    ctx.onPromptNote(({ player }) => (note && player.hurriedFor !== undefined && player.hurriedFor < TOLD_S ? note : null));
  },
});
