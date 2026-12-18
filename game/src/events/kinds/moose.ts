import { HERD_REACH, registerKind } from "./registry";
import type { Pt } from "../../types";

declare module "./registry" {
  interface RegisteredKinds {
    moose: true;
  }
}

registerKind({
  kind: "moose",
  hash: 22,
  destination: false,
  inToday: false,
  alert: { title: "Moose on the road", text: "A moose is standing on the main road and the cars are queuing", at: true },
  plan: ({ P, add, rnd }) => {
    if (rnd("moose") < 0.3) {
      const m0 = 8 + Math.floor(rnd("moose", 1) * 24) * 0.5;
      add(
        "moose",
        "🫎",
        "Moose on the road",
        "on the village main road",
        "traffic is stuck behind it. Walk up slowly and let it lose interest",
        P.bus.path.at(P.bus.stop + (rnd("moose", 3) - 0.5) * 2 * HERD_REACH) as Pt,
        m0,
        m0 + 3,
        0,
        true,
      );
    }
  },
});
