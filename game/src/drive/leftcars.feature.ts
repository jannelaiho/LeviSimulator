import { defineFeature } from "../features/context";
import { senderNear } from "../net/heard";
import { driveOf } from "../sim/vehicleBase";
import { LeftCars, LEFTCAR_QID } from "./leftCars";
import { standLeftCars } from "./leftCarStand";

const CHECK_S = 0.4;
const TAKER_M = 150;

declare module "../features/context" {
  interface Handles {
    leftcars: LeftCars;
  }
}

export default defineFeature("leftcars", {
  after: ["net", "quests"],
  mount(ctx) {
    const net = ctx.get("net");
    const cars = new LeftCars(
      (op, data) => net.sendCatchUp(op, LEFTCAR_QID, data),
      Math.random,
      (from, at) => {
        const car = "mine" in at ? driveOf(ctx.state()).vehicles.find((v) => v.id === at.mine) : at;
        return !car || senderNear(net.remotes.map, from, car.x, car.z, TAKER_M);
      },
    );
    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      cars.welcome(resumed);
    };
    ctx.onDispose(() => {
      net.onWelcome = prevWelcome;
    });
    ctx.onDispose(
      net.listenQuest(LEFTCAR_QID, (id, _nick, op, data) => {
        if (id === net.selfId) return;
        cars.receive(id, net.selfId, op, data, performance.now(), driveOf(ctx.state()).current);
      }),
    );
    const online = (id: number) => net.remotes.map.has(id);
    let wait = 0;
    ctx.onFrame("late", (f) => {
      wait -= f.dt;
      if (wait > 0) return;
      wait = CHECK_S;
      cars.forget(online, net.client.isOnline);
      standLeftCars(f.state, cars, ctx.simWorld, performance.now());
      const d = driveOf(f.state);
      if (net.client.isOnline) cars.tick(d.vehicles, d.current, net.selfId, performance.now());
    });
    ctx.debug("leftCars", cars);
    return cars;
  },
});
