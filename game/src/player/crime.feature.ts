/**
 * Crime, guns and the shop-menu extras (src/player/crime.ts), and the hooks that tie them to brawls: the brawl glue
 * asks it about arrests and the drawn gun. Published so the key handler, the touch buttons and the counter menus
 * can reach the gun and the menu rows.
 */
import { defineFeature } from "../features/context";
import { CrimeGlue } from "./crime";

export default defineFeature("crime", {
  after: ["brawl", "net", "interiors"],
  mount(ctx) {
    const brawl = ctx.get("brawl");
    const crime = new CrimeGlue({
      scene: ctx.scene,
      world: ctx.world,
      npcs: ctx.npcs,
      avatar: ctx.avatar,
      commands: ctx.commands,
      getState: ctx.state,
      hudRoot: ctx.hud.root,
      hooks: {
        choice: ctx.ui.choice,
        menuOpen: () => ctx.ui.choice.isOpen,
        toast: (text, kind = "info") => ctx.toast(text, kind),
      },
    });
    brawl.hooks = crime;
    brawl.indoor = ctx.get("interiors").fight;
    brawl.toast = (text) => ctx.toast(text, "bad");
    brawl.gunDrawn = () => !!crime.guns.drawn();
    brawl.rig = ctx.rig;
    crime.connectNet(ctx.get("net"));
    crime.connectInteriors(ctx.get("interiors"));
    crime.guns.attach(ctx.rig, ctx.camera);
    // the wheels are built after this mounts, so they are looked up when a key is pressed
    crime.guns.keysTaken = () => ctx.maybe("wheels")?.isOpen ?? false;
    ctx.onTick("steer", (t) => crime.guns.steer(t.input), { after: ["conga", "snowball"] });
    ctx.onFrame("player", (f) => crime.update(f.dt, f.paused));
    ctx.debug("crime", crime);
    return crime;
  },
});
