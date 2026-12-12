/**
 * The "Gear to keep" shelf at the ski rental counters: wardrobe pieces worn straight after paying, and a season lift
 * pass that leaves a day pass in the pocket every morning (src/shop/catalogue.ts).
 */
import { audio } from "../audio";
import { defineFeature } from "../features/context";
import { SHOP_ENABLED } from "../flags";
import type { MenuEntry } from "../sim/items";
import { addCounterExtra } from "../ui/counterExtras";
import { buyFromShop, hasSeasonPass, ownsLook, renewSeasonPass, SEASON_PASS_ID, SEASON_PASS_PRICE, SHOP_LOOKS } from "./catalogue";

const SHOP_PREFIX = "shop_";
const isRental = (sub: string): boolean => sub === "rental counter" || sub === "rental";

export default defineFeature(
  "shop",
  SHOP_ENABLED && {
    after: ["profiles"],
    mount(ctx) {
      const profiles = ctx.get("profiles");
      const rows = (sub: string): MenuEntry[] => {
        if (!isRental(sub)) return [];
        const s = ctx.state();
        const out: MenuEntry[] = [];
        if (!hasSeasonPass(s))
          out.push({
            kind: "action",
            id: SEASON_PASS_ID,
            label: "Season lift pass: a day pass waits for you every morning",
            short: "Season pass",
            price: SEASON_PASS_PRICE,
            group: "keep",
          });
        for (const l of SHOP_LOOKS)
          if (!ownsLook(s, l.id)) out.push({ kind: "action", id: l.id, label: `${l.name} (yours to keep)`, short: l.short, price: l.price, group: "keep" });
        return out;
      };
      const pick = (e: MenuEntry): boolean => {
        if (e.kind !== "action" || (e.id !== SEASON_PASS_ID && !e.id.startsWith(SHOP_PREFIX))) return false;
        const s = ctx.state();
        const r = buyFromShop(s, e.id);
        if (!r.ok) {
          if (r.why === "money") ctx.toast(`That's €${e.price}. You have €${Math.floor(s.stats.money)}. The teenager goes back to the phone.`, "bad");
          return true;
        }
        audio.play("cash", null, { gain: 0.6 });
        if (r.look) {
          profiles.wear(s, [r.look.id]);
          ctx.toast(`${r.look.name}: yours. ${r.look.line} Swap outfits in Phone (P) → Profile.`, "good");
        } else {
          profiles.save(s);
          ctx.toast("Season pass: today's lift pass is on it, and a fresh one every morning of the trip.", "good");
        }
        return true;
      };
      ctx.onDispose(addCounterExtra({ rows, pick }));
      ctx.debug("shop", { rows, pick });
      ctx.onTick("afterStep", () => renewSeasonPass(ctx.state()));
    },
  },
);
