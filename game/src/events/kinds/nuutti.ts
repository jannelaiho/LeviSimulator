import { END_H, START_H } from "../../nuutti/rules";
import { goatAt, goatRoute, phaseAt } from "../../nuutti/route";
import { season } from "../../season";
import { TIME_SCALE } from "../../sim/timeScale";
import { registerKind } from "./registry";

declare module "./registry" {
  interface RegisteredKinds {
    nuutti: true;
  }
}

const phase = { leg: 0, t: 0, atDoor: false };
const first = { x: 0, z: 0, yaw: 0, walking: false };

registerKind({
  kind: "nuutti",
  hash: 35,
  hideBeaconWhenDone: true,
  alert: {
    title: "Goats have got off the bus",
    text: "Four of them, from Ostrobothnia, going from cabin to cabin. They want what is left of Christmas.",
    at: true,
  },
  pos: (_P, h, now, out) => {
    const r = goatRoute.now;
    if (r) goatAt(r, phaseAt(r, (now - h.start) / TIME_SCALE, phase), 0, first);
    out[0] = r ? first.x : h.x;
    out[1] = r ? first.z : h.z;
    out[2] = out[3] = 0;
    return out;
  },
  plan: ({ P, add }) => {
    if (!season().nuutti) return;
    const [x, z] = P.bus.path.at(P.bus.stop);
    add(
      "nuutti",
      "🐐",
      "Goats at the door",
      "from cabin to cabin",
      "Christmas ends today: bring them something to eat or drink (E), or see what they take",
      [x, z],
      START_H,
      END_H,
      0,
      true,
    );
  },
});
