import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    blackout: true;
  }
}

registerKind({
  kind: "blackout",
  hash: 19,
  destination: false,
  alert: { title: "Power cut in Sirkka", text: "The fuse box near the square tripped. Fix it and the village pays", at: false },
  plan: ({ day, P, add, rnd }) => {
    if (day >= 2 && rnd("blackout") < 0.22) {
      const b0 = 17 + Math.floor(rnd("blackout", 1) * 9) * 0.5;
      add(
        "blackout",
        "🔌",
        "Power cut in Sirkka",
        "across the village",
        "street lamps and windows go dark until the grid comes back or someone fixes the fuse box",
        P.square,
        b0,
        b0 + 1.5 + Math.floor(rnd("blackout", 2) * 3) * 0.5,
        0,
        true,
      );
    }
  },
});
