import { defineFeature } from "../features/context";
import { hopBlock, hopWait, HOP_BLOCK_TEXT } from "../sim/hop";
import { hopSpots } from "../sim/hopSpots";
import { driveOf, taxiFee } from "../sim/vehicle";
import { FAR_M, nearestHop } from "./travel";
import { questsPhoneApp } from "./phoneApp";

export default defineFeature("questsPhone", {
  after: ["phone", "quests", "guide", "maps"],
  mount(ctx) {
    const phone = ctx.get("phone");
    const quests = ctx.get("quests");
    const guide = ctx.get("guide");
    const big = ctx.get("maps").big;
    const markId = (id: string) => `quest:${id}`;
    const hopFor = (t: { x: number; z: number }) => nearestHop(ctx.state().player, t, hopSpots(ctx.simWorld));
    phone.questsApp = questsPhoneApp({
      log: () => quests.log(ctx.state()),
      sections: () => quests.sections.map((f) => f(ctx.state())).join(""),
      track: (n) => quests.track(n),
      drop: (id) => quests.drop(id),
      leaveCoop: () => quests.leaveCoop(),
      ways: (id, t) => {
        const s = ctx.state();
        const canRide = (s.player.mode === "walk" || s.player.mode === "ski") && !s.interior && !driveOf(s).taxi;
        const far = Math.hypot(t.x - s.player.x, t.z - s.player.z) > FAR_M;
        const h = hopFor(t);
        const b = hopBlock(s);
        const busy = big.hopBusy();
        return {
          marked: guide.isMarked(markId(id)),
          fare: far && canRide ? taxiFee(s, s.player.x, s.player.z, t.x, t.z) : null,
          hop: h
            ? { name: h.name, why: busy ? busy : b === "cooldown" ? `recharging, ready in ${Math.ceil(hopWait(s))} s` : b ? HOP_BLOCK_TEXT[b] : null }
            : null,
        };
      },
      offerMarked: (o) => guide.isMarked(markId(o.giverId)),
      markOffer: (o) => {
        const id = markId(o.giverId);
        if (guide.isMarked(id)) guide.clearWaypoint();
        else guide.setWaypoint({ id, name: o.giver, icon: "!" }, o);
      },
      go: (act, id, t) => {
        const e = { id: markId(id), name: t.label, icon: t.icon };
        if (act === "mark") {
          if (guide.isMarked(e.id)) guide.clearWaypoint();
          else guide.setWaypoint(e, t);
        } else if (act === "taxi") guide.taxi(e, t);
        else {
          const h = hopFor(t);
          const why = big.hopBusy() ?? (hopBlock(ctx.state()) ? HOP_BLOCK_TEXT[hopBlock(ctx.state())!] : null);
          if (!h || why) return void (why && ctx.toast(`Teleport: ${why}.`, "info"));
          ctx.ui.jump(`Teleporting to ${h.name}…`, () => {
            ctx.push({ type: "hop", id: h.id });
            ctx.rig.snap();
          });
          guide.setWaypoint(e, t);
        }
      },
    });
    ctx.onDispose(() => {
      phone.questsApp = null;
    });
    ctx.debug("questsPhone", { log: () => quests.log(ctx.state()) });
  },
});
