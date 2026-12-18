import { HERD_REACH, registerKind } from "./registry";
import type { Pt } from "../../types";

declare module "./registry" {
  interface RegisteredKinds {
    wallet: true;
  }
}

registerKind({
  kind: "wallet",
  hash: 20,
  destination: false,
  inToday: false,
  alert: { title: "Lost wallet on the street", text: "Somebody dropped it on the village main road", at: true },
  plan: ({ P, add, rnd }) => {
    if (rnd("wallet") < 0.4) {
      const w0 = 10 + Math.floor(rnd("wallet", 1) * 20) * 0.5;
      add(
        "wallet",
        "👛",
        "Lost wallet on the street",
        "on the village main road",
        "somebody dropped it, press E to pick it up",
        P.bus.path.at(P.bus.stop + (rnd("wallet", 3) - 0.5) * 2 * HERD_REACH) as Pt,
        w0,
        w0 + 2,
        0,
        true,
      );
    }
  },
});
