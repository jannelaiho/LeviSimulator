/**
 * Q uses whatever you hold, fists when the hands are empty (useItem.ts). Off with EQUIP_ENABLED, when the old Q
 * actions (hands, crime:dropWeapon) and R for throwing are the only routes.
 */
import { WEAPONS, type WeaponId } from "../combat/weapons";
import { defineFeature } from "../features/context";
import { EQUIP_ENABLED } from "../flags";
import { drinkName } from "../sim";
import type { ItemId } from "../sim/types";
import { registerAction } from "./actions";
import { useItemActions, type UseItem } from "./useItem";

declare module "../features/context" {
  interface Handles {
    useItem: UseItem;
  }
}

export default defineFeature(
  "useItem",
  EQUIP_ENABLED && {
    after: ["crime", "brawl", "throws", "keys"],
    mount(ctx) {
      const crime = ctx.get("crime");
      const brawl = ctx.get("brawl");
      const throws = ctx.get("throws");
      const use = useItemActions(
        {
          now: () => performance.now() / 1000,
          drinkName: (item) => drinkName(item as ItemId),
          weaponName: (id) => WEAPONS[id as WeaponId].name.toLowerCase(),
          canThrow: () => throws.canThrow(),
          throwStart: () => throws.press(),
          throwEnd: () => throws.release(),
          winding: () => throws.winding,
          swing: (kind) => void brawl.swing(kind),
          fire: () => void crime.guns.fireOnce(),
          fightOk: (s) => !s.interior || brawl.indoorOk,
        },
        true,
      );
      for (const a of use.actions) ctx.onDispose(registerAction(a));
      ctx.onFrame("player", (f) => use.observe(f.state));
      return use;
    },
  },
);
