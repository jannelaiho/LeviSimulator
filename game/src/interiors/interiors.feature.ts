import { defineFeature } from "../features/context";
import { InteriorSystem } from "./index";
import { prepareSurfaces } from "./surfaces";
import { runIdle } from "../idle";
import { coatLook } from "../player/coatCheck";
import { bannedAt } from "../sim/brawl";
import { priceOf } from "../sim/party";
import { withCounterExtras } from "../ui/counterExtras";

export default defineFeature("interiors", {
  after: ["net", "maps"],
  mount(ctx) {
    runIdle(prepareSurfaces);
    const net = ctx.get("net");
    const interiors = new InteriorSystem({
      world: ctx.world,
      outdoor: ctx.scene,
      parent: ctx.app,
      outdoorBubbles: ctx.npcs.bubbles,
      playerLook: () => coatLook(ctx.avatar.look),
      warm: (scene) => ctx.gfx.warm(scene, ctx.camera),
      hooks: {
        push: (c) => ctx.push(c),
        toast: (text, kind = "info") => ctx.toast(text, kind),
        sells: (item) => {
          const s = ctx.state();
          return !bannedAt(s, s.player.venueId) && s.stats.money >= priceOf(s, item, ctx.simWorld);
        },
        openCounter: (title, sub, entries, line) => {
          const room = ctx.state().interior?.id;
          // the crime glue mounts after this one, so it is looked up when a counter opens
          const rows = () => withCounterExtras(sub, ctx.maybe("crime")?.extendMenu(sub, entries) ?? entries);
          ctx.ui.openCounter(
            title,
            sub.charAt(0).toUpperCase() + sub.slice(1),
            line,
            rows,
            () => ctx.state().player.mode === "inside" && ctx.state().interior?.id === room,
          );
        },
      },
    });
    ctx.simWorld.interior = (id) => interiors.interiorWorld(id);
    interiors.connectNet(
      () => net.remotes.map.values(),
      (id) => net.remotes.map.get(id),
      () => net.selfId,
    );
    net.doorOf = (id) => interiors.interiorWorld(id)?.door;
    net.interiorFlags = () => interiors.wireFlags();
    net.chatHook = (id, nick, text, self) => interiors.chatBubble(id, nick, text, self, true);
    ctx.get("maps").big.others = () => {
      const out: { nick: string; x: number; z: number; color: string; inside: boolean }[] = [];
      for (const rp of net.remotes.map.values()) {
        const cur = rp.cur;
        if (!cur) continue;
        const door = cur.interior ? interiors.interiorWorld(cur.interior)?.door : null;
        if (cur.interior && !door) continue;
        out.push({
          nick: rp.nick,
          x: door ? door.x : cur.x,
          z: door ? door.z : cur.z,
          color: `#${rp.look.jacket.getHexString()}`,
          inside: !!cur.interior || cur.mode === "inside",
        });
      }
      return out;
    };
    return interiors;
  },
});
