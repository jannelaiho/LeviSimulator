import { registerKind } from "./registry";
import type { Pt } from "../../types";
import { dogAt, realSecs } from "../../huskyrun/sim";

declare module "./registry" {
  interface RegisteredKinds {
    husky: true;
  }
}

registerKind({
  kind: "husky",
  hash: 23,
  hideBeaconWhenDone: true,
  alert: { title: "Runaway husky team", text: "A sled team has slipped its stake on the main road", at: true },
  pos: (P, h, now, out) => {
    dogAt(P.bus.path, P.bus.stop, realSecs(now - h.start), realSecs(h.end - h.start), 0, out);
    return out;
  },
  plan: ({ day, P, add, rnd }) => {
    if (day >= 2 && rnd("husky") < 0.3) {
      const k0 = 11 + Math.floor(rnd("husky", 1) * 12) * 0.5;
      add(
        "husky",
        "🐕",
        "Runaway husky team",
        "on the village main road",
        "a sled team slipped its stake, catch the dogs and calm them",
        P.bus.path.at(P.bus.stop) as Pt,
        k0,
        k0 + 3,
        0,
        true,
      );
    }
  },
});
