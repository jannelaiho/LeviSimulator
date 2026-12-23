import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    wedding: true;
  }
}

registerKind({
  kind: "wedding",
  inToday: false,
  hideBeaconWhenDone: true,
  alert: { title: "Wedding without a cake", text: "Fetch a cake from the shop to the hotel", at: true },
  plan: ({ day, P, add, rnd, has }) => {
    if (day >= 2 && rnd("wedding") < 0.25 && !has("lost", "stranded", "flight")) {
      const w0 = 10 + Math.floor(rnd("wedding", 1) * 16) * 0.5;
      add(
        "wedding",
        "💒",
        "Wedding without a cake",
        "at a village hotel",
        "fetch a cake from the shop and carry it carefully (E)",
        P.hotels[Math.min(P.hotels.length - 1, Math.floor(rnd("wedding", 3) * P.hotels.length))],
        w0,
        w0 + 4,
        0,
        true,
      );
    }
  },
});
