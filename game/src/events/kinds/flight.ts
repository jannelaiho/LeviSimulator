import { registerKind } from "./registry";
import type { Pt } from "../../types";

declare module "./registry" {
  interface RegisteredKinds {
    flight: true;
  }
}

registerKind({
  kind: "flight",
  hash: 27,
  inToday: false,
  alert: { title: "Tourist about to miss a flight", text: "Somebody at the bus stop needs a lift to the airport, fast", at: true },
  plan: ({ day, P, add, rnd }) => {
    if (day >= 2 && rnd("flight") < 0.3) {
      const f0 = 10 + Math.floor(rnd("flight", 1) * 16) * 0.5;
      add(
        "flight",
        "✈️",
        "Tourist about to miss a flight",
        "at the bus stop",
        "get them to the airport door in time (E)",
        P.bus.path.at(P.bus.stop) as Pt,
        f0,
        f0 + 3,
        0,
        true,
      );
    }
  },
});
