import { endHour, startHour } from "../../kokko/rules";
import { pointAnchor } from "../../place/anchors";
import { season } from "../../season";
import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    kokko: true;
  }
}

registerKind({
  kind: "kokko",
  plan: ({ add }) => {
    const { holySaturday, sun } = season();
    if (!holySaturday) return;
    const { x, z } = pointAnchor("easter.bonfire");
    add("kokko", "🔥", "Easter bonfire", "by the pond", "it keeps the witches away; sausages by the fire (E)", [x, z], startHour(sun), endHour(sun), 45);
  },
});
