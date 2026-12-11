/**
 * The equipped item, always in view (EQUIP_ENABLED): a one-slot hotbar left of the minimap with the item's icon,
 * the Q keycap and what Q does with it, and the same icon on the touch HANDS button (equipShown). Janne asked
 * for this slot to be permanent and fully visible (10 Dec), unlike the prompt line, which fades.
 */
import { defineFeature } from "../features/context";
import { WEAPONS, type WeaponId } from "../combat/weapons";
import { EQUIP_ENABLED } from "../flags";
import { current } from "../player/actions";
import { drinkName } from "../sim";
import { equipped, inHand, type EquipCtx, type Equipped } from "../sim/equipped";
import type { ItemId } from "../sim/types";
import { TUBE } from "../sledhill/physics";
import { TOUCH } from "../ui/device";
import { ICON } from "../ui/touch";
import { equipShown, slotIcon, slotName, slotVerb } from "./slot";

const CSS = `
.hud-equip{position:absolute;right:206px;bottom:76px;display:flex;align-items:center;gap:10px;min-width:150px;max-width:230px;box-sizing:border-box;padding:8px 12px 8px 10px;border-left:3px solid var(--sign);color:var(--paper)}
.hud-equip .ic{display:grid;place-items:center;flex:none;width:34px;height:34px}
.hud-equip .ic svg{width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.hud-equip .tx{display:flex;flex-direction:column;gap:3px;min-width:0}
.hud-equip .vb{font:700 16px/18px var(--f-body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hud-equip .vb .kc{margin-right:7px}
.hud-equip .vb.none{color:var(--muted)}
.hud-equip .nm{font:500 12px/1.1 var(--f-body);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ui.pregame .hud-equip{display:none}
`;

/** the verb is looked up this often (it ranks every Q action) */
const VERB_S = 0.1;

export default defineFeature(
  "equipHotbar",
  EQUIP_ENABLED && {
    after: ["useItem"],
    mount(ctx) {
      const eq: Equipped = { kind: "empty", id: null };
      const ectx: EquipCtx = { mount: null, sled: null };
      let root: HTMLDivElement | null = null,
        ic: HTMLSpanElement | null = null,
        vb: HTMLSpanElement | null = null,
        nm: HTMLSpanElement | null = null;
      if (!TOUCH) {
        const style = document.createElement("style");
        style.textContent = CSS;
        document.head.append(style);
        root = document.createElement("div");
        root.className = "panel hud-equip";
        root.innerHTML = `<span class="ic"></span><div class="tx"><span class="vb"></span><span class="nm"></span></div>`;
        ctx.hud.root.append(root);
        ic = root.querySelector(".ic");
        vb = root.querySelector(".vb");
        nm = root.querySelector(".nm");
        ctx.onDispose(() => {
          root!.remove();
          style.remove();
        });
      }
      let next = 0;
      let shownIcon = "",
        shownVerb = "\u0000",
        shownName = "";
      ctx.onFrame("afterRemotes", (f) => {
        if (!f.playing || f.clock < next) return;
        next = f.clock + VERB_S;
        const s = f.state;
        const ride = ctx.maybe("ride");
        const tours = ctx.maybe("tours");
        const sled = ctx.maybe("sledHill");
        const act = tours?.active;
        ectx.mount = ride?.ride ? "reindeer" : act?.kind === "husky" ? "husky" : act?.kind === "reindeer" ? "sleigh" : null;
        ectx.sled = sled?.carry ? (sled.carry.sled.kind === TUBE ? "tube" : "toboggan") : null;
        const q = current("Q", s);
        // when Q goes to the hands (sipping on the lift, smoking with a sled), show the hands, as useItem sees them
        if (q?.id.startsWith("use:")) inHand(s, null, eq);
        else equipped(s, ectx, eq);
        let qLabel: string | null = null;
        if (q) {
          try {
            qLabel = q.label(s);
          } catch {
            qLabel = null;
          }
        }
        equipShown.icon = slotIcon(eq);
        equipShown.verb = slotVerb(eq, q?.id ?? null, qLabel);
        if (!root) return;
        if (shownIcon !== equipShown.icon) {
          shownIcon = equipShown.icon;
          ic!.innerHTML = ICON[equipShown.icon];
        }
        if (shownVerb !== equipShown.verb) {
          shownVerb = equipShown.verb;
          vb!.classList.toggle("none", !shownVerb);
          vb!.innerHTML = shownVerb ? `<b class="kc">Q</b>` : "";
          vb!.append(shownVerb || "nothing to do");
        }
        const name = slotName(
          eq,
          (id) => drinkName(id as ItemId),
          (id) => WEAPONS[id as WeaponId].name.toLowerCase(),
        );
        if (shownName !== name) {
          shownName = name;
          nm!.textContent = name;
        }
      });
      ctx.debug("equipHotbar", equipShown);
      return equipShown;
    },
  },
);

declare module "../features/context" {
  interface Handles {
    equipHotbar: typeof equipShown;
  }
}
