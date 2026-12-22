import { registerKind } from "./registry";
import type { Pt } from "../../types";
import { BOLT_FROM, BOLT_TO, boltSpot, FieldFrame, RACE_HOUR } from "../../reindeerbolt/field";
import { HOME } from "../../reindeerbolt/sim";

declare module "./registry" {
  interface RegisteredKinds {
    bolt: true;
  }
}

registerKind({
  kind: "bolt",
  hash: 33,
  hideBeaconWhenDone: true,
  alert: {
    title: "Runaway racing reindeer",
    text: "A racing reindeer is loose at the reindeer field. Get behind it and drive it back to its handler",
    at: true,
  },
  pos: (_P, h, _now, out) => {
    const mine = boltSpot.start === h.start;
    out[0] = mine ? boltSpot.x : h.x;
    out[1] = mine ? boltSpot.z : h.z;
    out[2] = out[3] = 0;
    return out;
  },
  plan: ({ P, add, rnd, has }) => {
    if (!has("reindeer") || rnd("bolt") >= 0.5) return;
    const f = new FieldFrame(P.field);
    add(
      "bolt",
      "🦌",
      "Runaway racing reindeer",
      "at the reindeer field",
      "the spare slipped its rein. Get behind it and drive it back to its handler",
      [f.x(HOME.s, HOME.l), f.z(HOME.s, HOME.l)] as Pt,
      RACE_HOUR + BOLT_FROM / 60,
      RACE_HOUR + BOLT_TO / 60,
      0,
      true,
    );
  },
});
