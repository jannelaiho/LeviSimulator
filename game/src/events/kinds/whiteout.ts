import { pickSpot } from "../../whiteout/rules";
import type { Pt } from "../../types";
import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    whiteout: true;
  }
}

registerKind({
  kind: "whiteout",
  hash: 32,
  inToday: false,
  destination: false,
  hideBeaconWhenDone: true,
  alert: { title: "Whiteout on the fell", text: "A family is lost off-piste in the storm. Follow their shouts.", at: false },
  plan: ({ day, P, add, rnd }) => {
    if (day < 2 || rnd("whiteout") >= 0.2) return;
    const w0 = 10 + Math.floor(rnd("whiteout", 1) * 12) * 0.5;
    const spots: Pt[] = [];
    for (let i = 0; i < 24; i++) {
      const q = P.torch.path.at(P.torch.path.total * (0.02 + (i / 24) * 0.6));
      spots.push([q[0] - q[3] * 25, q[1] + q[2] * 25]);
    }
    const [x, z] = pickSpot(spots, [...P.hotels, ...P.shops], rnd("whiteout", 3));
    add(
      "whiteout",
      "🌨️",
      "Whiteout on the fell",
      `above the ${P.torch.name}`,
      "a family is lost off-piste: find them by their shouts (E)",
      [x, z],
      w0,
      w0 + 3,
      0,
      true,
    );
  },
});
