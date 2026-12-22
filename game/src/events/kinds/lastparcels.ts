import { season } from "../../season";
import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    lastparcels: true;
  }
}

registerKind({
  kind: "lastparcels",
  hash: 34,
  hideBeaconWhenDone: true,
  alert: { title: "Joulupukki has sat down", text: "Every house offered him a glass. Four parcels are still in the sack.", at: true },
  plan: ({ P, add }) => {
    if (!season().christmasEve) return;
    add(
      "lastparcels",
      "🎁",
      "Joulupukki's last parcels",
      "by the village square",
      "every house offered him a glass, and four parcels are left: take them round (E)",
      P.santa,
      14,
      24,
      0,
      true,
    );
  },
});
