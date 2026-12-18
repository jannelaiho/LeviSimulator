import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    impostor: true;
  }
}

registerKind({
  kind: "impostor",
  hash: 25,
  inToday: false,
  alert: { title: "Fake Santa on the square", text: "Santas everywhere on the square, and one of them is a fraud", at: true },
  plan: ({ day, P, add, rnd }) => {
    if (day >= 2 && rnd("impostor") < 0.35) {
      const m0 = 14 + Math.floor(rnd("impostor", 1) * 8) * 0.25;
      add(
        "impostor",
        "🎅",
        "Too many Santas",
        "around the village square",
        "one of them is not Joulupukki: find the fake and accuse him (E)",
        P.square,
        m0,
        m0 + 2,
        0,
        true,
      );
    }
  },
});
