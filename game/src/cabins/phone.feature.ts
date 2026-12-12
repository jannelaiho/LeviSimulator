/**
 * The cabin shop on the phone: the same rent and buy deals as the sign by each cabin's door, from the phone. The
 * rules and prices are in catalogue.ts; this only draws them and does the toast and the save.
 */
import { audio } from "../audio";
import { defineFeature } from "../features/context";
import { CABINS_ENABLED } from "../flags";
import { buyCabin, cabinDef, CABINS, BUY_PRICE, rentCabin, rentLeftText, RENT_PRICE } from "./catalogue";
import { cabinsPhoneApp } from "./phoneApp";
import { cabinCards } from "./phoneModel";

export default defineFeature(
  "cabinsPhone",
  CABINS_ENABLED && {
    after: ["phone", "profiles", "cabins"],
    mount(ctx) {
      const phone = ctx.get("phone");
      const profiles = ctx.get("profiles");
      // a cabin stands where its building's outline is centred: that needs no door of the other feature
      const centre = new Map<string, { x: number; z: number }>();
      for (const def of CABINS) {
        const b = ctx.world.features.buildings.find((q) => q.id === def.building);
        if (!b || !b.points.length) continue;
        let x = 0,
          z = 0;
        for (const [px, pz] of b.points) {
          x += px;
          z += pz;
        }
        centre.set(def.id, { x: x / b.points.length, z: z / b.points.length });
      }

      const deal = (id: string, kind: "rent" | "buy"): boolean => {
        const s = ctx.state();
        const r = kind === "rent" ? rentCabin(s, id) : buyCabin(s, id);
        if (!r.ok) {
          if (r.why === "money") {
            const price = kind === "rent" ? RENT_PRICE : BUY_PRICE;
            ctx.toast(`That's €${price}. You have €${Math.floor(s.stats.money)}. Lapland is not cheap.`, "bad");
          }
          return false;
        }
        audio.play("cash", null, { gain: 0.6 });
        profiles.save(s);
        const name = cabinDef(id)?.name ?? "The cabin";
        ctx.toast(
          kind === "rent"
            ? `${name} is yours ${rentLeftText(s) ?? "for now"}. The key was under the mat, like the owner said.`
            : `${name} is yours. The owner shakes your hand and leaves the sauna wood.`,
          "good",
        );
        return true;
      };

      phone.cabinsApp = cabinsPhoneApp({
        cards: () => cabinCards(ctx.state(), (id) => centre.get(id) ?? null),
        money: () => ctx.state().stats.money,
        rent: (id) => deal(id, "rent"),
        buy: (id) => deal(id, "buy"),
      });
      ctx.onDispose(() => {
        phone.cabinsApp = null;
      });
      ctx.debug("cabinsPhone", {
        cards: () => cabinCards(ctx.state(), (id) => centre.get(id) ?? null),
        rent: (id: string) => deal(id, "rent"),
        buy: (id: string) => deal(id, "buy"),
      });
    },
  },
);
