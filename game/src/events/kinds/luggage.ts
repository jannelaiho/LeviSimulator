import { registerKind } from "./registry";
import type { SimState } from "../../sim/types";

const bagMissing = (s: SimState): boolean => {
  const b = (s as { airport?: { bag: string } }).airport?.bag;
  return b === "lost" || b === "reported";
};

declare module "./registry" {
  interface RegisteredKinds {
    luggage: true;
  }
}

registerKind({
  kind: "luggage",
  hash: 26,
  destination: false,
  inToday: false,
  alert: { title: "Your bag has turned up", text: "Kittilä airport called: the lost-luggage desk has it", at: true, only: bagMissing, own: true },
  plan: ({ day, P, add, rnd }) => {
    if (day >= 2 && rnd("luggage") < 0.5) {
      const l0 = 9 + Math.floor(rnd("luggage", 1) * 24) * 0.5;
      add("luggage", "🧳", "Your bag has turned up", "at Kittilä airport", "the lost-luggage desk has called: collect it", P.airport, l0, l0 + 4, 0, true);
    }
  },
});
