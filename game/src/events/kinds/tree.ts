import { HERD_REACH, registerKind } from "./registry";
import type { Pt } from "../../types";

declare module "./registry" {
  interface RegisteredKinds {
    tree: true;
  }
}

registerKind({
  kind: "tree",
  hash: 24,
  inToday: false,
  alert: { title: "Fallen tree on the road", text: "A storm felled a tree across the main road and the cars are queuing", at: true },
  plan: ({ day, P, storm, add, rnd }) => {
    if (storm || (day >= 2 && rnd("tree") < 0.08)) {
      // a storm leaves a tree across the main road once it has blown over; otherwise the odd windy night does
      const t0 = storm ? Math.ceil(storm[1] / 15) / 4 + 0.25 : 8 + Math.floor(rnd("tree", 1) * 20) * 0.5;
      add(
        "tree",
        "🌲",
        "Fallen tree on the road",
        "on the village main road",
        "traffic is stuck behind it. Saw it up together (E on the stroke), more hands go faster",
        P.bus.path.at(P.bus.stop + (rnd("tree", 3) - 0.5) * 2 * HERD_REACH) as Pt,
        t0,
        t0 + 3,
        0,
        true,
      );
    }
  },
});
