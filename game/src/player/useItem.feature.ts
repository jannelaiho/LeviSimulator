import { WEAPONS, type WeaponId } from "../combat/weapons";
import { defineFeature } from "../features/context";
import { drinkName } from "../sim";
import type { ItemId } from "../sim/types";
import { registerAction } from "./actions";
import { useItemActions, type UseItem } from "./useItem";

const FISTS_UP_S = 8;

declare module "../features/context" {
  interface Handles {
    useItem: UseItem;
  }
}

export default defineFeature("useItem", {
  after: ["crime", "brawl", "throws", "keys"],
  mount(ctx) {
    const crime = ctx.get("crime");
    const brawl = ctx.get("brawl");
    const throws = ctx.get("throws");
    const use = useItemActions({
      now: () => performance.now() / 1000,
      drinkName: (item) => drinkName(item as ItemId),
      weaponName: (id) => WEAPONS[id as WeaponId].name.toLowerCase(),
      canThrow: () => throws.canThrow(),
      throwStart: () => throws.press(),
      throwEnd: () => throws.release(),
      winding: () => throws.winding,
      swing: (kind) => void brawl.swing(kind),
      fire: () => void crime.guns.fireOnce(),
      holster: () => crime.guns.holster(),
      aimed: () => crime.guns.aim > 0.5,
      fightOk: (s) => !s.interior || brawl.indoorOk,
      inFight: () =>
        performance.now() / 1000 - brawl.fightAt < FISTS_UP_S || brawl.guardKept || ctx.npcs.angryCount > 0 || !!ctx.maybe("interiors")?.fight.fighting,
    });
    for (const a of use.actions) ctx.onDispose(registerAction(a));
    ctx.onFrame("player", (f) => use.observe(f.state));
    return use;
  },
});
