import { season } from "../../season";
import { onceDark } from "../../season/evening";
import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    drone: true;
  }
}

const DARK_DEG = 4;

registerKind({
  kind: "drone",
  hash: 31,
  inToday: false,
  alert: { title: "Drone light show", text: "The evening drone show is on above the village square", at: true },
  plan: ({ day, P, add, rnd }) => {
    if (day >= 2 && rnd("drone") < 0.25) {
      const d0 = onceDark(season().sun, 18 + Math.floor(rnd("drone", 1) * 8) * 0.5, DARK_DEG, 23.5);
      add(
        "drone",
        "🛸",
        "Drone light show",
        "above the village square",
        "one drone is about to glitch: catch it when it lands (E)",
        P.square,
        d0,
        d0 + 2.5,
        0,
        true,
      );
    }
  },
});
