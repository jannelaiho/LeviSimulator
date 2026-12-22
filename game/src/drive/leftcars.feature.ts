import { defineFeature } from "../features/context";
import { driveOf } from "../sim/vehicleBase";
import { LeftCars, LEFTCAR_QID } from "./leftCars";
import { standLeftCars } from "./leftCarStand";

const CHECK_S = 0.4;

export default defineFeature("leftcars", {
  after: ["net", "quests"],
  mount(ctx) {
    const net = ctx.get("net");
    const cars = new LeftCars((op, data) => net.sendQuest(op, LEFTCAR_QID, data));
    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      cars.welcome();
    };
    ctx.onDispose(
      net.listenQuest(LEFTCAR_QID, (id, _nick, op, data) => {
        if (id === net.selfId) return;
        const lost = cars.receive(id, net.selfId, op, data, performance.now());
        const d = driveOf(ctx.state());
        if (lost !== null && lost !== d.current) d.vehicles = d.vehicles.filter((v) => v.id !== lost || v.propId >= 0);
      }),
    );
    const online = (id: number) => net.remotes.map.has(id);
    let wait = 0;
    ctx.onFrame("late", (f) => {
      wait -= f.dt;
      if (wait > 0) return;
      wait = CHECK_S;
      cars.forget(online);
      standLeftCars(f.state, cars, ctx.simWorld);
      const d = driveOf(f.state);
      if (net.client.isOnline) cars.tick(d.vehicles, d.current, performance.now());
    });
    ctx.debug("leftCars", cars);
  },
});
