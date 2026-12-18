import { HERD_REACH, registerKind } from "./registry";
import type { Pt } from "../../types";

declare module "./registry" {
  interface RegisteredKinds {
    lost: true;
  }
}

registerKind({
  kind: "lost",
  hash: 28,
  inToday: false,
  alert: { title: "Lost tourist", text: "Somebody on the main road cannot find their hotel", at: true },
  plan: ({ day, P, add, rnd }) => {
    if (day >= 2 && rnd("lost") < 0.3 && rnd("flight") >= 0.3) {
      const l0 = 10 + Math.floor(rnd("lost", 1) * 16) * 0.5;
      add(
        "lost",
        "🧭",
        "Lost tourist",
        "on the village main road",
        "they cannot find their hotel: walk them there (E)",
        P.bus.path.at(P.bus.stop + (rnd("lost", 3) - 0.5) * 2 * HERD_REACH) as Pt,
        l0,
        l0 + 3,
        0,
        true,
      );
    }
  },
});
