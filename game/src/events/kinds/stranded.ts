import { HERD_REACH, registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    stranded: true;
  }
}

registerKind({
  kind: "stranded",
  hash: 29,
  inToday: false,
  alert: { title: "Broken-down snowmobile", text: "A guide is stuck beside the main road and needs a spare part", at: true },
  plan: ({ day, P, add, rnd, has }) => {
    if (day >= 2 && rnd("stranded") < 0.25 && !has("lost")) {
      const g0 = 10 + Math.floor(rnd("stranded", 1) * 16) * 0.5;
      const q = P.bus.path.at(P.bus.stop + (rnd("stranded", 3) - 0.5) * 2 * HERD_REACH);
      add(
        "stranded",
        "🛵",
        "Broken-down snowmobile",
        "beside the village main road",
        "a guide needs a spark plug from the shop (E)",
        [q[0] - q[3] * 7, q[1] + q[2] * 7],
        g0,
        g0 + 3,
        0,
        true,
      );
    }
  },
});
