import { season } from "../../season";
import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    impostor: true;
  }
}

registerKind({
  kind: "impostor",
  inToday: false,
  alert: {
    title: "Fake Santa on the square",
    text: "Santas everywhere on the square, and one of them is a fraud: look for the slipped beard and white trainers",
    at: true,
  },
  plan: ({ day, P, add, rnd }) => {
    if (season().xmas > 0 && day >= 2 && rnd("impostor") < 0.35) {
      const m0 = 14 + Math.floor(rnd("impostor", 1) * 8) * 0.25;
      add(
        "impostor",
        "🎅",
        "Too many Santas",
        "around the village square",
        "one is a fraud: slipped beard, white trainers. Walk up to each and accuse the fake (E)",
        P.square,
        m0,
        m0 + 2,
        0,
        true,
      );
    }
  },
});
