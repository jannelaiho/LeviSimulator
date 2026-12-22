import { pointAnchor } from "../../place/anchors";
import { season } from "../../season";
import { clock, sunRises, sunSets } from "../../season/firstSunrise";
import { END_H, LEAD_MIN, START_H } from "../../firstSunrise/rules";
import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    sunrise: true;
  }
}

registerKind({
  kind: "sunrise",
  hash: 35,
  hideBeaconWhenDone: true,
  plan: ({ add }) => {
    const { firstSunrise, sun } = season();
    if (!firstSunrise) return;
    const view = pointAnchor("sunrise.view");
    add(
      "sunrise",
      "🌅",
      "First sunrise of the year",
      "on top of the fell",
      `the first sun in three weeks, up from ${clock(sunRises(sun))} to ${clock(sunSets(sun))}: look south, coffee on the fire (E)`,
      [view.x, view.z],
      START_H,
      END_H,
      LEAD_MIN,
    );
  },
});
