import { keyLayout, keyText, withKeyLayout } from "../ui/keyLayout";
import { defineFeature } from "../features/context";
import { WEAPONS, type WeaponId } from "../combat/weapons";
import { current } from "../player/actions";
import { drinkName } from "../sim";
import { equipped, inHand, type EquipCtx, type Equipped } from "../sim/equipped";
import type { ItemId } from "../sim/types";
import { TUBE } from "../sledhill/physics";
import { TOUCH } from "../ui/device";
import { ICON } from "../ui/touchIcons";
import { equipShown, skisHint, slotIcon, slotName, slotVerb } from "./slot";

const CSS = `
.hud-equip{position:absolute;right:206px;bottom:76px;display:flex;align-items:center;gap:10px;min-width:150px;max-width:260px;box-sizing:border-box;padding:8px 12px 8px 10px;box-shadow:var(--mis);color:var(--paper)}
.hud-equip .ic{display:grid;place-items:center;flex:none;width:34px;height:34px}
.hud-equip .ic svg{width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.hud-equip .tx{display:flex;flex-direction:column;gap:3px;min-width:0}
.hud-equip .vb{font:700 16px/18px var(--f-body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hud-equip .vb .kc{margin-right:7px}
.hud-equip .vb.none{color:var(--muted)}
.hud-equip .nm{font:500 12px/1.1 var(--f-body);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hud-equip .hk{display:flex;gap:10px;margin-top:3px;font:500 11px/16px var(--f-body);color:var(--muted);white-space:nowrap}
.hud-equip .hk span{display:inline-flex;align-items:center;gap:5px}
.hud-equip .hk kbd{min-width:20px;padding:0 4px;box-sizing:border-box;text-align:center;background:var(--frost);box-shadow:none;color:var(--paper);font:600 10px/15px var(--f-display);vertical-align:0}
.hud-equip .hk .c[hidden]{display:none}
.hud-equip.idle,.ui.pregame .hud-equip,#app:has(:is(.mg,.bg-hud,.kar).show) .hud-equip{display:none}
`;

const VERB_S = 0.1;

export default defineFeature("equipHotbar", {
  after: ["useItem"],
  mount(ctx) {
    const eq: Equipped = { kind: "empty", id: null };
    const ectx: EquipCtx = { mount: null, sled: null };
    let root: HTMLDivElement | null = null,
      ic: HTMLSpanElement | null = null,
      vb: HTMLSpanElement | null = null,
      nm: HTMLSpanElement | null = null,
      ck: HTMLSpanElement | null = null,
      cl: HTMLSpanElement | null = null;
    if (!TOUCH) {
      const style = document.createElement("style");
      style.textContent = CSS;
      document.head.append(style);
      root = document.createElement("div");
      root.className = "panel hud-equip";
      root.innerHTML = `<span class="ic"></span><div class="tx"><span class="vb"></span><span class="nm"></span><div class="hk"><span><kbd>Tab</kbd>Inventory</span><span class="c" hidden><kbd>C</kbd><span class="cl"></span></span></div></div>`;
      ctx.hud.root.append(root);
      ic = root.querySelector(".ic");
      vb = root.querySelector(".vb");
      nm = root.querySelector(".nm");
      ck = root.querySelector(".hk .c");
      cl = root.querySelector(".hk .cl");
      const inventoryKey = root.querySelector("kbd")!;
      const skisKey = root.querySelector(".c kbd")!;
      ctx.onDispose(
        withKeyLayout(() => {
          inventoryKey.textContent = keyText("Tab");
          skisKey.textContent = keyText("C");
        }),
      );
      ctx.onDispose(() => {
        root!.remove();
        style.remove();
      });
    }
    let next = 0;
    let shownLayout = keyLayout();
    let shownIdle = false;
    let shownIcon = "",
      shownVerb = "\u0000",
      shownName = "",
      shownC = "\u0000";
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
      equipShown.verb = slotVerb(eq, q?.id ?? null, qLabel, q?.kind?.(s) ?? null);
      if (!root) return;
      const idle = eq.kind === "empty" && !equipShown.verb;
      if (shownIdle !== idle) {
        shownIdle = idle;
        root.classList.toggle("idle", idle);
      }
      if (shownIcon !== equipShown.icon) {
        shownIcon = equipShown.icon;
        ic!.innerHTML = ICON[equipShown.icon];
      }
      if (shownVerb !== equipShown.verb || shownLayout !== keyLayout()) {
        shownLayout = keyLayout();
        shownVerb = equipShown.verb;
        vb!.classList.toggle("none", !shownVerb);
        vb!.innerHTML = shownVerb ? `<b class="kc">${keyText("Q")}</b>` : "";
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
      const c = current("C", s);
      let cLabel: string | null = null;
      if (c) {
        try {
          cLabel = c.label(s);
        } catch {
          cLabel = null;
        }
      }
      const cHint = skisHint(cLabel);
      if (shownC !== cHint) {
        shownC = cHint;
        ck!.hidden = !cHint;
        cl!.textContent = cHint;
      }
    });
    ctx.debug("equipHotbar", equipShown);
    return equipShown;
  },
});

declare module "../features/context" {
  interface Handles {
    equipHotbar: typeof equipShown;
  }
}
