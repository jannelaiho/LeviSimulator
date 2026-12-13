/**
 * The venue interiors (src/interiors): rooms built on demand, their people and the wire flags. Published for the many
 * features that add things to rooms; the room builder itself is a lazy chunk the system prefetches.
 */
import { defineFeature } from "../features/context";
import { InteriorSystem } from "./index";
import { coatLook } from "../player/coatCheck";
import { withCounterExtras } from "../ui/counterExtras";

export default defineFeature("interiors", {
  after: ["net", "maps"],
  mount(ctx) {
    const net = ctx.get("net");
    const interiors = new InteriorSystem({
      world: ctx.world,
      outdoor: ctx.scene,
      parent: ctx.app,
      outdoorBubbles: ctx.npcs.bubbles,
      playerLook: () => coatLook(ctx.avatar.look),
      hooks: {
        push: (c) => ctx.push(c),
        toast: (text, kind = "info") => ctx.toast(text, kind),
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
    net.interiorFlags = () => interiors.wireFlags();
    net.chatHook = (id, nick, text, self) => interiors.chatBubble(id, nick, text, self);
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
