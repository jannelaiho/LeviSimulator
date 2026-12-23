import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    injured: true;
  }
}

registerKind({
  kind: "injured",
  inToday: false,
  alert: { title: "Injured skier on the slope", text: "A skier is down. Call ski patrol or tow them to the base.", at: true },
  plan: ({ day, P, add, rnd }) => {
    if (day >= 2 && rnd("injured") < 0.4) {
      const i0 = 10 + Math.floor(rnd("injured", 1) * 14) * 0.25;
      const at = P.torch.path.at(P.torch.path.total * (0.2 + rnd("injured", 3) * 0.45));
      add("injured", "🚑", "Injured skier", `on the ${P.torch.name}`, "call ski patrol or tow them to the base (E)", [at[0], at[1]], i0, i0 + 4, 0, true);
    }
  },
});
